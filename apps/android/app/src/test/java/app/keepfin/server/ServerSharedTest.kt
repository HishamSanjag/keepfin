package app.keepfin.server

import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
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
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

private fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** The server's shared routes as 4.3.1 of the spec describes them. */
private class FakeShared : PeerHttp {
    class Item(val id: String, val bytes: ByteArray, val media: String = "audio", val hasArt: Boolean = false) {
        val hex = sha(bytes)
    }

    var version = "v1"
    val spaces = LinkedHashMap<String, MutableList<Item>>()
    val names = HashMap<String, String>()
    val log = ArrayList<String>()
    val requests = ArrayList<JSONObject>()
    var corrupt = false
    var down = false
    var art = ByteArray(0)

    fun space(id: String, name: String, vararg items: Item) { spaces[id] = items.toMutableList(); names[id] = name; version += "+" }

    private fun reply(code: Int, body: ByteArray = ByteArray(0), headers: Map<String, String> = emptyMap()): Response =
        Response.Builder().request(Request.Builder().url("http://server/x").build()).protocol(Protocol.HTTP_1_1).code(code).message("x")
            .apply { headers.forEach { (k, v) -> header(k, v) } }.body(body.toResponseBody("application/octet-stream".toMediaType())).build()

    override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response {
        if (down) throw java.io.IOException("down")
        log += "$method $path ${headers["if-none-match"].orEmpty()}".trim()
        if (path == "/api/v1/sync/shared") {
            if (headers["if-none-match"] == version) return reply(304)
            val list = JSONArray().also { a ->
                spaces.forEach { (id, items) ->
                    a.put(JSONObject().put("id", id).put("name", names[id]).put("kind", "music").put("ownerName", "Sama").put("level", "view").put("count", items.size).put("bytes", items.sumOf { it.bytes.size.toLong() }))
                }
            }
            return reply(200, JSONObject().put("version", version).put("spaces", list).toString().toByteArray())
        }
        if (path.startsWith("/api/v1/sync/shared/art/")) return if (art.isEmpty()) reply(404) else reply(200, art)
        if (path.startsWith("/v1/revisions/")) {
            val hex = path.removePrefix("/v1/revisions/").substringBefore('?')
            val itemId = java.net.URLDecoder.decode(path.substringAfter("item="), "UTF-8")
            val item = spaces.values.flatten().firstOrNull { it.hex == hex && it.id == itemId } ?: return reply(404)
            val data = if (corrupt) item.bytes.copyOf().also { it[0] = (it[0] + 1).toByte() } else item.bytes
            val from = headers["range"]?.removePrefix("bytes=")?.substringBefore('-')?.toInt()
            return if (from == null) reply(200, data) else reply(206, data.copyOfRange(from, data.size))
        }
        return reply(404)
    }

    override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject {
        if (down) throw java.io.IOException("down")
        if (path == "/api/v1/request") { requests += json!!.getJSONObject("request"); return JSONObject().put("result", JSONObject.NULL) }
        val m = Regex("^/api/v1/sync/shared/([^/]+)/items\\?limit=(\\d+)(?:&after=(.+))?$").matchEntire(path) ?: throw PeerHttpError(404, "x", "no")
        log += "GET $path"
        val id = java.net.URLDecoder.decode(m.groupValues[1], "UTF-8")
        val items = (spaces[id] ?: throw PeerHttpError(404, "not_found", "Not found.")).sortedBy { it.id }
        val after = m.groupValues[3].takeIf { it.isNotEmpty() }?.let { java.net.URLDecoder.decode(it, "UTF-8") }
        val rest = items.filter { after == null || it.id > after }
        val page = rest.take(m.groupValues[2].toInt().coerceAtMost(2000))
        val out = JSONObject().put("items", JSONArray().also { a ->
            page.forEach { a.put(JSONObject().put("id", it.id).put("title", "Song ${it.id}").put("media", it.media).put("content", "sha256:${it.hex}").put("size", it.bytes.size).put("addedAt", 5L).put("hasArt", it.hasArt)) }
        })
        if (rest.size > page.size) out.put("next", page.last().id)
        return out
    }

    override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = throw UnsupportedOperationException()
}

class ServerSharedTest {
    private val dir: File = Files.createTempDirectory("keepfin-shared").toFile()
    private var metered = false
    private var free = Long.MAX_VALUE / 2
    private fun make() = ServerShared(dir, canMoveFiles = { !metered }, usable = { free })
    private val never = { false }
    private fun bytes(seed: Int, n: Int = 300) = ByteArray(n) { (it * 7 + seed).toByte() }

    @Test fun `the list and the items are read and a repeat answers 304 without refetching`() {
        val net = FakeShared().apply { space("sp1", "Road trip", FakeShared.Item("a", bytes(1)), FakeShared.Item("b", bytes(2))) }
        val s = make()
        s.pass(net, never)
        val sp = s.state.value.spaces.single()
        assertEquals("Road trip", sp.name)
        assertEquals("Sama", sp.ownerName)
        assertEquals("view", sp.level)
        assertEquals(2, sp.count)
        assertEquals(listOf("a", "b"), s.items("sp1").map { it.id })
        net.log.clear()
        s.pass(net, never)
        assertEquals(listOf("GET /api/v1/sync/shared v1+"), net.log) // If-None-Match sent, nothing else asked
    }

    @Test fun `pages are followed until there is no next`() {
        val items = (0 until 4500).map { FakeShared.Item("i%05d".format(it), bytes(it % 200, 20)) }
        val net = FakeShared().apply { space("big", "Big", *items.toTypedArray()) }
        val s = make()
        s.pass(net, never)
        assertEquals(3, net.log.count { it.contains("/items?") })
        assertTrue(net.log.any { it.contains("after=i01999") })
        assertEquals(4500, s.items("big", null, 10_000).size)
        assertEquals(listOf("i00001", "i00002"), s.items("big", "i00000", 2).map { it.id }) // paging from the snapshot, by id
    }

    @Test fun `a change of version fetches again`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        net.spaces["sp1"]!!.add(FakeShared.Item("b", bytes(2)))
        net.version = "v2"
        s.pass(net, never)
        assertEquals(2, s.state.value.spaces.single().let { s.items(it.id).size })
    }

    @Test fun `the snapshot survives a restart and reads offline`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        make().pass(net, never)
        val again = make()
        assertEquals("One", again.state.value.spaces.single().name)
        assertEquals(listOf("a"), again.items("sp1").map { it.id })
        assertFalse(again.state.value.online)
    }

    @Test fun `keeping a space downloads its files into the private cache, hash checked, and counts their bytes`() {
        val a = FakeShared.Item("a", bytes(1, 500))
        val b = FakeShared.Item("b", bytes(2, 700))
        val net = FakeShared().apply { space("sp1", "One", a, b) }
        val s = make()
        s.pass(net, never)
        assertEquals(0L, s.keptBytes()) // nothing kept until asked
        s.setKeep("sp1", true)
        assertEquals(0, s.pass(net, never))
        val row = s.state.value.spaces.single()
        assertTrue(row.keep)
        assertEquals(2, row.kept)
        assertEquals(1200L, row.keptBytes)
        assertEquals(1200L, s.keptBytes())
        assertTrue(s.keptFile("a")!!.absolutePath.startsWith(dir.absolutePath))
        assertTrue(s.items("sp1").all { it.kept })
        assertTrue(net.log.any { it.startsWith("GET /v1/revisions/${a.hex}?item=a") })
    }

    @Test fun `a file that does not match its hash is never kept`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))); corrupt = true }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        assertEquals(1, s.pass(net, never))
        assertNull(s.keptFile("a"))
        assertEquals(0L, s.keptBytes())
    }

    @Test fun `a half downloaded file resumes with a range`() {
        val a = FakeShared.Item("a", bytes(1, 1000))
        val net = FakeShared().apply { space("sp1", "One", a) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        File(dir, "parts").mkdirs()
        File(dir, "parts/${a.hex}.part").writeBytes(a.bytes.copyOfRange(0, 400))
        s.pass(net, never)
        assertNotNull(s.keptFile("a"))
    }

    @Test fun `files wait on mobile data and when there is no room`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        metered = true
        assertEquals(1, s.pass(net, never))
        metered = false
        free = 10
        assertEquals(1, s.pass(net, never))
        free = Long.MAX_VALUE / 2
        assertEquals(0, s.pass(net, never))
    }

    @Test fun `turning keep off removes the files at once but keeps the list`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        s.pass(net, never)
        s.setKeep("sp1", false)
        assertEquals(0L, s.keptBytes())
        assertEquals(1, s.state.value.spaces.size)
        assertEquals(listOf("a"), s.items("sp1").map { it.id })
    }

    @Test fun `a space no longer listed is revoked with its snapshot and kept files`() {
        val net = FakeShared().apply {
            space("sp1", "One", FakeShared.Item("a", bytes(1)))
            space("sp2", "Two", FakeShared.Item("b", bytes(2)))
        }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true); s.setKeep("sp2", true)
        s.pass(net, never)
        assertEquals(2, s.state.value.spaces.size)
        net.spaces.remove("sp1"); net.version = "v9"
        s.pass(net, never)
        assertEquals(listOf("sp2"), s.state.value.spaces.map { it.id })
        assertNull(s.item("a"))
        assertTrue(s.items("sp1").isEmpty())
        assertNull(s.keptFile("a"))
        assertEquals(1, dir.resolve("files").listFiles()!!.size) // only space two's file remains
        assertFalse(File(dir, "snapshots").listFiles()!!.any { it.name.contains("sp1") })
        // and it stays gone after a restart
        assertEquals(listOf("sp2"), make().state.value.spaces.map { it.id })
    }

    @Test fun `a space whose items answer 404 is revoked too`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        s.pass(net, never)
        net.version = "v5" // the list still names it but the items route no longer shows it
        val gone = object : PeerHttp by net {
            override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject =
                if (path.contains("/items?")) throw PeerHttpError(404, "not_found", "Not found.") else net.json(method, path, json, timeoutMs)
        }
        s.pass(gone, never)
        assertTrue(s.state.value.spaces.isEmpty())
        assertEquals(0L, s.keptBytes())
    }

    @Test fun `content two kept spaces share survives taking one of them back`() {
        val same = bytes(3)
        val net = FakeShared().apply {
            space("sp1", "One", FakeShared.Item("a", same))
            space("sp2", "Two", FakeShared.Item("b", same))
        }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true); s.setKeep("sp2", true)
        s.pass(net, never)
        s.setKeep("sp1", false)
        assertNotNull(s.keptFile("b"))
    }

    @Test fun `offline the snapshot reads and only kept files play`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1)), FakeShared.Item("b", bytes(2))) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        s.pass(net, never)
        // a new item appears while the phone can still list but a later pass cannot reach the server
        net.down = true
        assertThrows(java.io.IOException::class.java) { s.pass(net, never) }
        s.setOnline(false)
        assertFalse(s.state.value.online)
        assertEquals(2, s.items("sp1").size)
        assertTrue(s.items("sp1").all { it.kept })
        assertNotNull(s.keptFile("a"))
    }

    @Test fun `items that are not kept are marked so the screens can dim them offline`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        assertFalse(s.items("sp1").single().kept)
        assertNull(s.keptFile("a"))
    }

    @Test fun `an older server without shared routes changes nothing`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        val old = object : PeerHttp by net {
            override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response =
                if (path == "/api/v1/sync/shared") Response.Builder().request(Request.Builder().url("http://x/").build()).protocol(Protocol.HTTP_1_1).code(404).message("x").body(ByteArray(0).toResponseBody(null)).build()
                else net.request(method, path, json, body, contentLength, headers, timeoutMs)
        }
        s.pass(old, never)
        assertEquals(1, s.state.value.spaces.size)
    }

    @Test fun `favourite and add to playlist go through the request route as the person`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.request(net, JSONObject().put("op", "libraryFavorite").put("id", "a").put("favorite", true))
        assertEquals("libraryFavorite", net.requests.single().getString("op"))
    }

    @Test fun `a favourite that succeeds shows in the snapshot at once and survives a restart`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        assertFalse(s.items("sp1").single().favorite)
        s.request(net, JSONObject().put("op", "libraryFavorite").put("id", "a").put("favorite", true))
        assertTrue(s.items("sp1").single().favorite)
        assertTrue(make().items("sp1").single().favorite)
        s.request(net, JSONObject().put("op", "libraryFavorite").put("id", "a").put("favorite", false))
        assertFalse(s.items("sp1").single().favorite)
    }

    @Test fun `actions refuse without a connection`() {
        val s = make()
        assertThrows(SharedNeedsServer::class.java) { s.request(null, JSONObject().put("op", "libraryFavorite")) }
        val down = FakeShared().apply { down = true }
        assertThrows(SharedNeedsServer::class.java) { s.request(down, JSONObject().put("op", "libraryFavorite")) }
    }

    @Test fun `art is cached for offline and absent when the item has none`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1), hasArt = true), FakeShared.Item("b", bytes(2))); art = byteArrayOf(1, 2, 3) }
        val s = make()
        s.pass(net, never)
        assertNull(s.art("a", null)) // not cached yet and no connection
        assertEquals(3L, s.art("a", net)!!.length())
        assertNotNull(s.art("a", null)) // now offline
        assertNull(s.art("b", net))
    }

    @Test fun `clearing forgets everything`() {
        val net = FakeShared().apply { space("sp1", "One", FakeShared.Item("a", bytes(1))) }
        val s = make()
        s.pass(net, never)
        s.setKeep("sp1", true)
        s.pass(net, never)
        s.clear()
        assertTrue(s.state.value.spaces.isEmpty())
        assertFalse(dir.exists() && dir.resolve("files").exists())
    }

    @Test fun `the wire is parsed leniently`() {
        val (v, spaces) = parseSharedList(JSONObject("""{"version":"x","spaces":[{"id":"s","name":"N","kind":"music","ownerName":"O","level":"add","count":3,"bytes":99},{"nope":1}]}"""))
        assertEquals("x", v)
        assertEquals(SharedSpace("s", "N", "music", "O", "add", 3, 99), spaces.single())
        val (items, next) = parseSharedItems(JSONObject("""{"items":[{"id":"i","title":"T","artist":"A","track":2,"duration":61.5,"media":"video","content":"sha256:${"a".repeat(64)}","size":10,"addedAt":7,"hasArt":true}],"next":"i"}"""), "s")
        assertEquals("i", next)
        val item = items.single()
        assertEquals(2, item.track); assertEquals(61.5, item.duration!!, 0.0); assertEquals("video", item.media); assertTrue(item.hasArt)
        assertNull(item.album)
        assertFalse(item.favorite)
        assertTrue(parseSharedItems(JSONObject("""{"items":[{"id":"i","favorite":true}]}"""), "s").first.single().favorite)
        assertEquals("a".repeat(64), contentHex(item.content))
        assertNull(contentHex("sha256:xyz"))
    }
}
