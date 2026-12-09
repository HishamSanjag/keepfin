package app.keepfin.server

import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderError
import app.keepfin.net.PeerHttp
import java.io.ByteArrayOutputStream
import java.net.URLEncoder
import org.json.JSONObject

// Pictures between this phone and the server (R5), after the files: what the server lacks goes up, what this phone lacks comes down.
// Names are compared by listing; a picture is published whole (the folder stages it, then renames) or not at all.

private val ART_NAME = Regex("^[A-Za-z0-9_][A-Za-z0-9_.~%-]{0,200}\\.(jpg|png|webp)$")
private const val MAX_ART_BYTES = 8_000_000

/** What to send and what to fetch, from the names on each side. Only names that are pictures count. */
internal class ArtPlan(val up: List<String>, val down: List<String>)

internal fun planArt(server: Set<String>, here: Set<String>): ArtPlan {
    val s = server.filter { ART_NAME.matches(it) }.toSet()
    val h = here.filter { ART_NAME.matches(it) }.toSet()
    // a picture cut from a video frame is a stand-in; a real picture on the other side makes it pointless to move
    val serverReal = s.filter { !isFrameArt(it) }.map { artIdOf(it) }.toSet()
    val hereReal = h.filter { !isFrameArt(it) }.map { artIdOf(it) }.toSet()
    return ArtPlan(
        up = (h - s).filter { !(isFrameArt(it) && artIdOf(it) in serverReal) }.sorted(),
        down = (s - h).filter { !(isFrameArt(it) && artIdOf(it) in hereReal) }.sorted(),
    )
}

/** True for `<item id>.frame.<ext>`: a picture cut from a video frame, which a real picture replaces. */
internal fun isFrameArt(name: String): Boolean = name.substringBeforeLast('.').endsWith(".frame")

/** The item id a picture file belongs to. */
internal fun artIdOf(name: String): String = name.substringBeforeLast('.').removeSuffix(".frame")

/** The best picture for [itemId] among the file names: a real one first, then a stand-in frame. Names are `<id>.<ext>` or `<id>.frame.<ext>`. */
internal fun pickArt(names: Collection<String>, itemId: String): String? {
    val own = names.filter { artIdOf(it) == itemId }
    return own.firstOrNull { !isFrameArt(it) } ?: own.firstOrNull()
}

/** True for bytes that start like a jpeg, png or webp picture. */
internal fun looksLikePicture(b: ByteArray): Boolean {
    if (b.size <= 12) return false
    val jpeg = b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte()
    val png = b[0] == 0x89.toByte() && b[1] == 0x50.toByte() && b[2] == 0x4E.toByte() && b[3] == 0x47.toByte()
    val webp = b[0] == 0x52.toByte() && b[1] == 0x49.toByte() && b[8] == 0x57.toByte() && b[9] == 0x45.toByte()
    return jpeg || png || webp
}

class ArtOutcome(val uploaded: Int, val downloaded: Int, val failed: Int)

internal class ServerArt(private val folder: FolderAccess, private val artDir: String, private val log: (String) -> Unit = {}) {
    /** One pass; a picture that fails is counted and tried again on the next pass. */
    fun run(client: PeerHttp, libraryId: String, cancelled: () -> Boolean, canMove: () -> Boolean = { true }): ArtOutcome {
        if (!canMove()) return ArtOutcome(0, 0, 0)
        val base = "/v1/libraries/${URLEncoder.encode(libraryId, "UTF-8")}/art"
        val listed = client.json("GET", base)
        val server = HashSet<String>()
        val rows = listed.optJSONArray("art")
        if (rows != null) for (i in 0 until rows.length()) rows.optJSONObject(i)?.optString("name")?.let { server.add(it) }
        val here = try { folder.list(artDir).entries.filter { !it.isDirectory }.map { it.name }.toSet() } catch (e: FolderError.NotFound) { emptySet() }
        val plan = planArt(server, here)
        var up = 0
        var down = 0
        var failed = 0
        for (name in plan.up) {
            if (cancelled()) break
            if (try { upload(client, base, name) } catch (e: java.io.IOException) { false }) up++ else failed++
        }
        for (name in plan.down) {
            if (cancelled()) break
            if (try { download(client, base, name) } catch (e: java.io.IOException) { false } catch (e: FolderError) { false }) down++ else failed++
        }
        if (up + down + failed > 0) log("pictures: $up sent, $down received" + if (failed > 0) ", $failed will be tried again" else "")
        return ArtOutcome(up, down, failed)
    }

    private fun upload(client: PeerHttp, base: String, name: String): Boolean {
        val size = folder.stat("$artDir/$name")?.size ?: return false
        if (size <= 0 || size > MAX_ART_BYTES) return false
        val response = folder.openRead("$artDir/$name").use { client.request("PUT", "$base/${URLEncoder.encode(name, "UTF-8")}", body = it, contentLength = size, timeoutMs = 120_000L) }
        return response.use { it.code == 200 }
    }

    private fun download(client: PeerHttp, base: String, name: String): Boolean {
        client.request("GET", "$base/${URLEncoder.encode(name, "UTF-8")}", timeoutMs = 120_000L).use { response ->
            if (response.code != 200) return false
            val out = ByteArrayOutputStream()
            val buf = ByteArray(32 * 1024)
            response.body!!.byteStream().use { input ->
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > MAX_ART_BYTES) return false
                }
            }
            val bytes = out.toByteArray()
            if (!looksLikePicture(bytes)) return false
            folder.mkdirs(artDir)
            if (folder.stat("$artDir/$name") != null) return true
            folder.publish("$artDir/$name", bytes)
            // the real picture is here: the stand-in for the same item goes
            if (!isFrameArt(name)) {
                val id = artIdOf(name)
                try { folder.list(artDir).entries.filter { !it.isDirectory && isFrameArt(it.name) && artIdOf(it.name) == id }.forEach { folder.remove("$artDir/${it.name}") } } catch (e: FolderError) { }
            }
            return true
        }
    }
}
