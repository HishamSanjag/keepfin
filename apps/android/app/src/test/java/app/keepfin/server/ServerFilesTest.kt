package app.keepfin.server

import app.keepfin.core.copies.AutoKeep
import app.keepfin.core.copies.DesiredEntry
import app.keepfin.core.copies.Holds
import app.keepfin.core.copies.KeepCandidate
import app.keepfin.core.copies.autoPicks
import app.keepfin.core.copies.Tier
import app.keepfin.folder.FakeFolderAccess
import app.keepfin.folder.FolderAccess
import app.keepfin.folder.sql.KeepContext
import app.keepfin.net.PeerHttp
import java.io.File
import java.io.InputStream
import java.nio.file.Files
import java.security.MessageDigest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.WebSocket
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** The server's revisions: HEAD, GET with Range and PUT with a path, the way the sync routes answer. */
private class FakeRevisions : PeerHttp {
    val files = HashMap<String, ByteArray>()
    val puts = ArrayList<Pair<String, String>>() // hex, path
    val gets = ArrayList<String?>() // the Range header of each GET
    var roomLeft = Long.MAX_VALUE
    var corrupt = false

    private fun reply(request: Request, code: Int, body: ByteArray = ByteArray(0), headers: Map<String, String> = emptyMap()): Response =
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("x")
            .apply { headers.forEach { (k, v) -> header(k, v) } }.body(body.toResponseBody("application/octet-stream".toMediaType())).build()

    override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response {
        val req = Request.Builder().url("http://server/x").build()
        val hex = path.removePrefix("/v1/revisions/").substringBefore('?')
        return when (method) {
            // with read=1 the server reads the file, so one damaged there is not held
            "HEAD" -> files[hex]?.takeIf { "read=1" !in path || sha(it) == hex }?.let { reply(req, 200, headers = mapOf("content-length" to it.size.toString())) } ?: reply(req, 404)
            "GET" -> {
                gets += headers["range"]
                val all = files[hex] ?: return reply(req, 404)
                val data = if (corrupt) all.copyOf().also { it[0] = (it[0] + 1).toByte() } else all
                val from = headers["range"]?.removePrefix("bytes=")?.substringBefore('-')?.toInt()
                if (from == null) reply(req, 200, data) else reply(req, 206, data.copyOfRange(from, data.size), mapOf("content-range" to "bytes $from-${data.size - 1}/${data.size}"))
            }
            "PUT" -> {
                val bytes = body!!.readBytes()
                if (bytes.size > roomLeft) return reply(req, 507, """{"error":"This file (${bytes.size} B) does not fit."}""".toByteArray())
                roomLeft -= bytes.size
                puts += hex to path.substringAfter("path=").let { java.net.URLDecoder.decode(it, "UTF-8") }
                files[hex] = bytes
                reply(req, 200, "{}".toByteArray())
            }
            else -> reply(req, 405)
        }
    }

    override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject = throw UnsupportedOperationException()
    override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = throw UnsupportedOperationException()
}

private class Catalog(val id: String, val path: String, val bytes: ByteArray, val space: String = "Music", val playedAt: Long? = null)

/** The library as the files step sees it: a catalogue, what this device placed, and a folder. */
private class FakePort(val catalog: List<Catalog>, override val folder: FakeFolderAccess = FakeFolderAccess()) : ServerFilesPort {
    val placed = LinkedHashMap<String, String>() // item -> path
    val folders = mapOf("music-space" to "Music")
    var downloaded = emptySet<String>()
    val placeCalls = ArrayList<Pair<String, String?>>()
    val deletedHere = LinkedHashMap<String, String>() // deleted item -> the path this device still holds it at
    var lastKeep: KeepContext? = null

    private fun hash(c: Catalog) = "sha256:" + sha(c.bytes)

    override fun heldDeleted() = deletedHere.map { HeldDeleted(it.key, it.value) }
    override fun toTrash(d: HeldDeleted) {
        val itemId = d.itemId
        val path = d.path
        val to = ".keepfin/trash/$itemId/${path.substringAfterLast('/')}"
        folder.mkdirs(".keepfin/trash/$itemId")
        folder.publishFrom(to, folder.openRead(path))
        folder.remove(path)
        d.record?.let { folder.replace(".keepfin/trash/$itemId/item.json", it) }
    }

    override fun desired(holds: Holds, keep: KeepContext): List<DesiredEntry> {
        lastKeep = keep
        val always = catalog.filter { holds.all || it.id in holds.items || it.space in holds.spaces }.mapTo(HashSet()) { it.id }
        val auto = holds.auto
        val picked = if (auto == null) emptySet<String>() else autoPicks(catalog.map { KeepCandidate(it.id, it.bytes.size.toLong(), false, it.playedAt) }, always, keep.downloadedHere, auto, keep.nowMs).toSet()
        return catalog.mapNotNull { c ->
            val tier = when (c.id) { in always -> Tier.Always; in picked -> Tier.Auto; else -> return@mapNotNull null }
            DesiredEntry(placed[c.id] ?: c.path, c.id, "op-${c.id}", hash(c), c.bytes.size.toLong(), tier)
        }
    }

    override fun held(): List<HeldFile> = placed.mapNotNull { (id, path) -> catalog.firstOrNull { it.id == id }?.let { HeldFile(id, path, hash(it), it.bytes.size.toLong(), if (it.space == "Music") "music-space" else it.space, it.playedAt) } }
    override fun spaceFolders() = folders
    override fun downloadedHere() = downloaded
    override fun place(itemId: String, path: String?) {
        placeCalls += itemId to path
        if (path == null) placed.remove(itemId) else placed[itemId] = path
    }
}

class ServerFilesTest {
    private val parts: File = Files.createTempDirectory("keepfin-parts").toFile()
    private val server = FakeRevisions()
    private val never = { false }

    private fun song(n: Int, size: Int = 100, playedAt: Long? = null, space: String = "Music") = Catalog("item-$n", "Music/Song $n.mp3", ByteArray(size) { (n + it).toByte() }, space, playedAt)

    private fun files(port: ServerFilesPort, rules: KeepRules = KeepRules(everything = true)) = ServerFiles(port, keep = { rules }, partsDir = parts)

    @Test fun `a deletion a sync brought moves the file this phone holds to the Trash, never destroys it`() {
        val bytes = ByteArray(50) { it.toByte() }
        val port = FakePort(emptyList())
        port.folder.mkdirs("Music")
        port.folder.publishFrom("Music/Gone.mp3", bytes.inputStream())
        port.deletedHere["item-9"] = "Music/Gone.mp3"
        val outcome = files(port).run(server, never)
        assertEquals(1, outcome.trashed)
        assertNull(port.folder.stat("Music/Gone.mp3"))
        assertArrayEquals(bytes, port.folder.files[".keepfin/trash/item-9/Gone.mp3"])
        // a file only this phone held is not sent anywhere on its way out, and nothing comes back down
        assertTrue(server.puts.isEmpty())
        assertTrue(server.gets.isEmpty())
        assertEquals(listOf("item-9" to null), port.placeCalls)
    }

    @Test fun `a deleted item whose file is already gone only loses its placement and a pass repeats nothing`() {
        val port = FakePort(emptyList())
        port.deletedHere["item-9"] = "Music/Missing.mp3"
        val f = files(port)
        assertEquals(0, f.run(server, never).trashed)
        assertEquals(listOf("item-9" to null), port.placeCalls)
        port.deletedHere.clear()
        assertEquals(0, f.run(server, never).trashed)
    }

    @Test fun `a deleted item is not wanted again, so the keep step never brings its file back`() {
        val keepSong = song(1)
        val port = FakePort(listOf(keepSong)) // the library no longer lists the deleted item 2 (status deleted)
        server.files[sha(keepSong.bytes)] = keepSong.bytes
        port.folder.mkdirs("Music")
        port.folder.publishFrom("Music/Song 2.mp3", ByteArray(10).inputStream())
        port.deletedHere["item-2"] = "Music/Song 2.mp3"
        files(port).run(server, never)
        assertNull(port.folder.stat("Music/Song 2.mp3"))
        assertEquals(1, server.gets.size) // only the wanted song was fetched
    }

    @Test fun `items the server made for this phone rank first like its own downloads`() {
        val port = FakePort(listOf(song(1)))
        port.downloaded = setOf("local-1")
        ServerFiles(port, keep = { KeepRules(everything = true) }, partsDir = parts, downloadedOnServer = { setOf("server-1") }).run(server, never)
        assertEquals(setOf("local-1", "server-1"), port.lastKeep!!.downloadedHere)
    }

    @Test fun `a wanted file comes down hash-checked and gets this device's placement`() {
        val s = song(1)
        server.files[sha(s.bytes)] = s.bytes
        val port = FakePort(listOf(s))
        val out = files(port).run(server, never)
        assertEquals(1, out.downloaded)
        assertArrayEquals(s.bytes, port.folder.read("Music/Song 1.mp3"))
        assertEquals(listOf("item-1" to "Music/Song 1.mp3"), port.placeCalls)
        assertFalse(File(parts, sha(s.bytes) + ".part").exists())
        // nothing more to do on the next pass
        val again = files(port).run(server, never)
        assertEquals(0, again.downloaded)
    }

    @Test fun `a file that arrives wrong is never kept`() {
        val s = song(1)
        server.files[sha(s.bytes)] = s.bytes
        server.corrupt = true
        val port = FakePort(listOf(s))
        val out = files(port).run(server, never)
        assertEquals(0, out.downloaded)
        assertEquals(1, out.pending)
        assertNull(port.folder.stat("Music/Song 1.mp3"))
        assertFalse(File(parts, sha(s.bytes) + ".part").exists())
        assertTrue(port.placeCalls.isEmpty())
    }

    @Test fun `a file the server does not have yet is left for a later pass`() {
        val s = song(1)
        val port = FakePort(listOf(s))
        val out = files(port).run(server, never)
        assertEquals(0, out.downloaded)
        assertEquals(1, out.pending)
    }

    @Test fun `a broken download resumes from the part with a Range request`() {
        val s = song(1, size = 1000)
        server.files[sha(s.bytes)] = s.bytes
        parts.mkdirs()
        File(parts, sha(s.bytes) + ".part").writeBytes(s.bytes.copyOfRange(0, 400))
        val port = FakePort(listOf(s))
        val out = files(port).run(server, never)
        assertEquals(1, out.downloaded)
        assertEquals(listOf<String?>("bytes=400-"), server.gets)
        assertArrayEquals(s.bytes, port.folder.read("Music/Song 1.mp3"))
    }

    @Test fun `a file already in place is never written over`() {
        val s = song(1)
        server.files[sha(s.bytes)] = s.bytes
        val port = FakePort(listOf(s))
        port.folder.mkdirs("Music")
        port.folder.publish("Music/Song 1.mp3", "mine".toByteArray())
        val out = files(port).run(server, never)
        assertEquals(0, out.downloaded)
        assertEquals("mine", String(port.folder.read("Music/Song 1.mp3")))
        assertTrue(server.gets.isEmpty())
    }

    @Test fun `a file only this phone holds goes up into the space folder, once`() {
        val s = song(1)
        val port = FakePort(listOf(s))
        port.placed["item-1"] = "Downloads/Song 1.mp3"
        port.folder.mkdirs("Downloads")
        port.folder.publish("Downloads/Song 1.mp3", s.bytes)
        val f = files(port, KeepRules())
        val out = f.run(server, never)
        assertEquals(1, out.uploaded)
        assertEquals(listOf(sha(s.bytes) to "Music/Song 1.mp3"), server.puts)
        assertEquals(0, out.pending)
        assertEquals(0, f.run(server, never).uploaded)
        assertEquals(1, server.puts.size)
    }

    @Test fun `no room on the server is said once and stays only on this phone`() {
        val s = song(1, size = 500)
        val port = FakePort(listOf(s))
        port.placed["item-1"] = "Music/Song 1.mp3"
        port.folder.mkdirs("Music")
        port.folder.publish("Music/Song 1.mp3", s.bytes)
        server.roomLeft = 100
        val f = files(port, KeepRules())
        val out = f.run(server, never)
        assertEquals(0, out.uploaded)
        assertEquals(0, out.pending)
        assertEquals("item-1", f.notOnServer().single().itemId)
        assertTrue(f.notOnServer().single().message.contains("does not fit"))
        assertTrue(port.folder.stat("Music/Song 1.mp3") != null)
        server.roomLeft = Long.MAX_VALUE
        f.run(server, never)
        assertTrue(f.notOnServer().isEmpty())
    }

    private fun held(port: FakePort, vararg songs: Catalog) {
        for (s in songs) {
            port.placed[s.id] = s.path
            port.folder.mkdirs("Music")
            port.folder.publish(s.path, s.bytes)
        }
    }

    @Test fun `automatic files over the cap go least recently played first, but only when the server has them`() {
        val a = song(1, size = 400, playedAt = 1_000) // oldest
        val b = song(2, size = 400, playedAt = 2_000)
        val c = song(3, size = 400, playedAt = 3_000)
        val port = FakePort(listOf(a, b, c))
        held(port, a, b, c)
        server.files[sha(a.bytes)] = a.bytes
        server.files[sha(c.bytes)] = c.bytes // b is only on this phone
        server.roomLeft = 0 // b cannot go up, so the server never holds it
        val rules = KeepRules(autoCapBytes = 800)
        val out = files(port, rules).run(server, never)
        // 1200 > 800: the oldest confirmed file (a) goes, which is enough once b stays; b and c remain
        assertEquals(1, out.evicted)
        assertNull(port.folder.stat(a.path))
        assertTrue(port.folder.stat(b.path) != null)
        assertTrue(port.folder.stat(c.path) != null)
        assertEquals(listOf("item-1" to null), port.placeCalls)
    }

    @Test fun `a file only this phone holds is never removed, even over the cap`() {
        val a = song(1, size = 600, playedAt = 1_000)
        val b = song(2, size = 600, playedAt = 2_000)
        val port = FakePort(listOf(a, b))
        held(port, a, b)
        server.roomLeft = 0 // nothing can go up, so the server never holds them
        val out = files(port, KeepRules(autoCapBytes = 100)).run(server, never)
        assertEquals(0, out.evicted)
        assertTrue(port.folder.stat(a.path) != null && port.folder.stat(b.path) != null)
    }

    @Test fun `chosen items are never evicted`() {
        val a = song(1, size = 600, playedAt = 1_000)
        val b = song(2, size = 600, playedAt = 2_000)
        val port = FakePort(listOf(a, b))
        held(port, a, b)
        server.files[sha(a.bytes)] = a.bytes
        server.files[sha(b.bytes)] = b.bytes
        val out = files(port, KeepRules(items = setOf("item-1"), autoCapBytes = 100)).run(server, never)
        assertEquals(1, out.evicted)
        assertTrue(port.folder.stat(a.path) != null) // always on this phone
        assertNull(port.folder.stat(b.path))
    }

    @Test fun `remove from this phone only takes files the server confirms, and no rule brings them back`() {
        val a = song(1)
        val b = song(2)
        val port = FakePort(listOf(a, b))
        held(port, a, b)
        server.files[sha(a.bytes)] = a.bytes // only a is on the server
        val f = files(port, KeepRules(everything = true))
        val out = f.removeConfirmed(server, listOf("item-1", "item-2"))
        assertEquals(1, out.removed)
        assertEquals(1, out.refused)
        assertNull(port.folder.stat(a.path))
        assertTrue(port.folder.stat(b.path) != null) // the server does not hold it: it stays
        f.run(server, never) // keeping everything does not restore what was let go
        assertNull(port.folder.stat(a.path))
    }

    @Test fun `getting an item once brings it back after it was let go, and a kept item cannot be removed`() {
        val a = song(1)
        val port = FakePort(listOf(a))
        held(port, a)
        server.files[sha(a.bytes)] = a.bytes
        val choices = HeldChoices()
        val f = ServerFiles(port, keep = { KeepRules(everything = true) }, partsDir = parts, choices = choices)
        f.removeConfirmed(server, listOf("item-1"))
        choices.want(listOf("item-1"), once = true)
        f.run(server, never)
        assertTrue(port.folder.stat(a.path) != null)
        val kept = ServerFiles(port, keep = { KeepRules(items = setOf("item-1")) }, partsDir = parts, choices = choices)
        assertEquals(0, kept.removeConfirmed(server, listOf("item-1")).removed)
    }

    @Test fun `free up counts first, then removes every confirmed file except the kept ones`() {
        val a = song(1, size = 300)
        val b = song(2, size = 400)
        val c = song(3, size = 500)
        val port = FakePort(listOf(a, b, c))
        held(port, a, b, c)
        for (s in listOf(a, b, c)) server.files[sha(s.bytes)] = s.bytes
        val f = files(port, KeepRules(items = setOf("item-3"), autoCapBytes = 0))
        val plan = f.freeUp(server, apply = false)
        assertEquals(2, plan.removed)
        assertEquals(700L, plan.bytes)
        assertTrue(port.folder.stat(a.path) != null) // counting removes nothing
        assertEquals(2, f.freeUp(server, apply = true).removed)
        assertNull(port.folder.stat(a.path))
        assertTrue(port.folder.stat(c.path) != null)
        assertEquals(0, f.freeUp(server, apply = false).removed)
    }

    @Test fun `remove asks the server again, never trusting what it held earlier`() {
        val a = song(1)
        val port = FakePort(listOf(a))
        held(port, a)
        server.files[sha(a.bytes)] = a.bytes
        val f = files(port, KeepRules(autoCapBytes = 0))
        assertEquals(1, f.freeUp(server, apply = false).removed) // the server is seen holding it
        server.files.clear() // then it lost the file: this phone's copy is the last one
        val out = f.removeConfirmed(server, listOf("item-1"))
        assertEquals(0, out.removed)
        assertEquals(1, out.refused)
        assertTrue(port.folder.stat(a.path) != null)
    }

    @Test fun `a file damaged on the server or changed on this phone is never removed`() {
        val songs = listOf(song(1), song(2), song(3))
        val port = FakePort(songs)
        val f = files(port)
        songs.forEach { server.files[sha(it.bytes)] = it.bytes }
        f.run(server, never)
        assertEquals(3, port.placed.size)
        server.files[sha(songs[0].bytes)] = ByteArray(100) { 7 }
        val edited = ByteArray(100) { 8 }
        port.folder.remove(songs[1].path)
        port.folder.publishFrom(songs[1].path, edited.inputStream())
        val out = f.removeConfirmed(server, songs.map { it.id })
        assertEquals(1, out.removed)
        assertEquals(listOf("item-1", "item-2"), port.placed.keys.sorted())
        assertArrayEquals(edited, port.folder.openRead(songs[1].path).use { it.readBytes() })
        // making room on its own goes by the same rule
        assertEquals(0, files(port, KeepRules(autoCapBytes = 1)).run(server, never).evicted)
    }

    @Test fun `a file kept through its space stays, and keep every file protects nothing`() {
        val a = song(1)
        val port = FakePort(listOf(a))
        held(port, a)
        server.files[sha(a.bytes)] = a.bytes
        assertEquals(0, files(port, KeepRules(spaces = setOf("Music"))).removeConfirmed(server, listOf("item-1")).removed)
        assertTrue(port.folder.stat(a.path) != null)
        assertEquals(1, files(port, KeepRules(everything = true)).removeConfirmed(server, listOf("item-1")).removed)
    }

    @Test fun `keeping a space brings back what was let go of that space only`() {
        val a = song(1)
        val b = Catalog("item-2", "Videos/v.mp4", ByteArray(40) { 2 }, space = "Videos")
        val port = FakePort(listOf(a, b))
        val choices = HeldChoices()
        choices.release(listOf("item-1", "item-2"))
        clearLetGoFor(KeepRules(), KeepRules(spaces = setOf("Music")), port, choices, 0L)
        assertEquals(setOf("item-2"), choices.released())
        clearLetGoFor(KeepRules(), KeepRules(items = setOf("item-2")), port, choices, 0L)
        assertEquals(emptySet<String>(), choices.released())
    }

    @Test fun `a deleted item's path that a live item uses now keeps its file`() {
        val s = song(1)
        val port = FakePort(listOf(s))
        held(port, s)
        port.deletedHere["item-9"] = "music/song 1.MP3"
        port.deletedHere["item-8"] = s.path
        server.files[sha(s.bytes)] = s.bytes
        assertEquals(0, files(port).run(server, never).trashed)
        assertArrayEquals(s.bytes, port.folder.read(s.path))
        assertEquals(listOf("item-9" to null, "item-8" to null), port.placeCalls)
    }

    private fun tiny(port: FakePort, choices: HeldChoices, cap: Long = 1) = ServerFiles(port, keep = { KeepRules(autoCapBytes = cap) }, partsDir = parts, choices = choices)

    @Test fun `an item got on purpose stays through automatic making room, until Free up`() {
        val a = song(1)
        val port = FakePort(listOf(a))
        server.files[sha(a.bytes)] = a.bytes
        val choices = HeldChoices()
        choices.got(listOf("item-1"))
        val f = tiny(port, choices)
        assertEquals(1, f.run(server, never).downloaded)
        assertEquals(0, f.run(server, never).evicted)
        assertTrue(port.folder.stat(a.path) != null)
        assertEquals(1, f.freeUp(server, apply = true).removed)
        assertNull(port.folder.stat(a.path))
    }

    @Test fun `an item got on purpose is remembered after a restart, and an older file still reads`() {
        val file = File(Files.createTempDirectory("keepfin-held").toFile(), "held.json")
        file.writeText("""{"v":1,"released":["x"],"once":[]}""")
        val old = HeldChoices(file)
        assertEquals(setOf("x"), old.released())
        assertEquals(emptySet<String>(), old.kept())
        old.got(listOf("item-1"))
        assertEquals(setOf("item-1"), HeldChoices(file).kept())
    }

    @Test fun `what Get them then pause fetches is not made room of until the phone uses the server again`() {
        val a = song(1)
        val b = song(2)
        val port = FakePort(listOf(a, b))
        for (s in listOf(a, b)) server.files[sha(s.bytes)] = s.bytes
        val choices = HeldChoices()
        choices.want(listOf("item-1", "item-2"), once = true)
        choices.hold(listOf("item-1", "item-2"))
        val f = tiny(port, choices)
        assertEquals(0, f.run(server, never).evicted)
        assertEquals(0, f.run(server, never).evicted) // a queued pass before the pause takes nothing either
        choices.unhold()
        assertEquals(2, f.run(server, never).evicted)
    }

    @Test fun `a fresh download is picked by the automatic tier and is not the first to go`() {
        val old = song(1, size = 400, playedAt = 1_000)
        val fresh = song(2, size = 400)
        val port = FakePort(listOf(old, fresh))
        held(port, old, fresh)
        port.downloaded = setOf("item-2")
        for (s in listOf(old, fresh)) server.files[sha(s.bytes)] = s.bytes
        assertEquals(1, files(port, KeepRules(autoCapBytes = 500)).run(server, never).evicted)
        assertTrue(port.folder.stat(fresh.path) != null)
        assertNull(port.folder.stat(old.path))
    }

    @Test fun `a file already standing with the item's content is placed, another one is left alone`() {
        val a = song(1)
        val b = song(2)
        val port = FakePort(listOf(a, b))
        port.folder.mkdirs("Music")
        port.folder.publish(a.path, a.bytes) // published, then the app was killed before the placement
        port.folder.publish(b.path, ByteArray(b.bytes.size))
        server.files[sha(a.bytes)] = a.bytes
        server.files[sha(b.bytes)] = b.bytes
        files(port).run(server, never)
        assertEquals(listOf("item-1" to a.path), port.placeCalls)
        assertTrue(server.gets.isEmpty())
    }

    @Test fun `keeping everything evicts nothing and the automatic tier off evicts nothing`() {
        val a = song(1, size = 600)
        val port = FakePort(listOf(a))
        held(port, a)
        server.files[sha(a.bytes)] = a.bytes
        assertEquals(0, files(port, KeepRules(everything = true)).run(server, never).evicted)
        assertEquals(0, files(port, KeepRules(autoCapBytes = 0)).run(server, never).evicted)
    }

    @Test fun `files wait while they should not move`() {
        val s = song(1)
        server.files[sha(s.bytes)] = s.bytes
        val port = FakePort(listOf(s))
        val out = ServerFiles(port, keep = { KeepRules(everything = true) }, partsDir = parts, canMoveFiles = { false }).run(server, never)
        assertEquals(0, out.downloaded)
        assertEquals(1, out.pending)
        assertTrue(server.gets.isEmpty())
    }

    @Test fun `a file goes where the space's folder is on the server`() {
        assertEquals("Music/a.mp3", serverPlacement("Downloads/a.mp3", "Music"))
        assertEquals("Music/sub/a.mp3", serverPlacement("Music/sub/a.mp3", "Music"))
        assertEquals("Downloads/a.mp3", serverPlacement("Downloads/a.mp3", null))
        assertEquals("Downloads/a.mp3", serverPlacement("Downloads/a.mp3", ""))
    }
}

class ServerKeepTest {
    @Test fun `the phone keeps 20 GB or a quarter of the free space when that is less`() {
        val gb = 1024L * 1024 * 1024
        assertEquals(20 * gb, defaultAutoCap(null))
        assertEquals(10 * gb, defaultAutoCap(40 * gb))
        assertEquals(20 * gb, defaultAutoCap(400 * gb))
        assertEquals(0L, defaultAutoCap(0))
    }

    @Test fun `the default rules are the automatic tier and nothing chosen`() {
        val holds = KeepRules().holds(80L * 1024 * 1024 * 1024)
        assertEquals(AutoKeep(20L * 1024 * 1024 * 1024, 30), holds.auto)
        assertFalse(holds.all)
        assertTrue(holds.items.isEmpty())
    }

    @Test fun `chosen items, spaces and playlists become the core's holds`() {
        val holds = KeepRules(items = setOf("i"), spaces = setOf("s"), playlists = setOf("p"), autoCapBytes = 5).holds(null)
        assertEquals(setOf("i"), holds.items)
        assertEquals(setOf("s"), holds.spaces)
        assertEquals(setOf("p"), holds.playlists)
        assertEquals(5L, holds.auto?.capBytes)
        assertNull(KeepRules(autoCapBytes = 0).holds(null).auto)
    }

    @Test fun `rules are saved and read back`() {
        val file = File(Files.createTempDirectory("keepfin-keep").toFile(), "keep.json")
        val rules = KeepRules(items = setOf("a", "b"), spaces = setOf("s"), everything = false, autoCapBytes = 7, autoDays = 10)
        KeepStore(file).set(rules)
        assertEquals(rules, KeepStore(file).get())
        assertEquals(KeepRules(), KeepStore(File(file.parentFile, "missing.json")).get())
    }
}
