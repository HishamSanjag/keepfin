package app.keepfin.server

import app.keepfin.folder.writeLocalAtomic
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.URLEncoder
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject

// Spaces other people shared with this person (dev-docs/plans/SERVER-MODE-SPEC.md 4.3 and 4.3.1). The phone asks the server which spaces it may
// see (`GET /api/v1/sync/shared`, a 304 when nothing changed), keeps a snapshot of each space's item list in app storage so the list reads
// offline, and, for the spaces the person marked "Keep on this phone", their files in a private cache (hash-checked, resumable). None of it
// ever goes into the person's own library or into public storage. A space that is no longer listed was revoked: its snapshot and files go at
// once. Free of Android classes; [ServerMode] supplies the live connection.

/** One shared space as the server lists it, with what this phone holds of it. */
data class SharedSpace(
    val id: String,
    val name: String,
    val kind: String,
    val ownerName: String,
    /** `view`, `add` or `manage`. */
    val level: String,
    val count: Int,
    val bytes: Long,
    /** "Keep on this phone" is on for this space. */
    val keep: Boolean = false,
    /** Items whose file is on this phone, and their size. */
    val kept: Int = 0,
    val keptBytes: Long = 0,
)

/** One item of a shared space. [kept]: its file is on this phone, so it plays offline. */
data class SharedItem(
    val id: String,
    val spaceId: String,
    val title: String,
    val artist: String? = null,
    val album: String? = null,
    val albumArtist: String? = null,
    val track: Int? = null,
    val disc: Int? = null,
    val year: Int? = null,
    val genre: String? = null,
    val duration: Double? = null,
    /** `audio`, `video`, `image` or `other`. */
    val media: String = "other",
    /** `sha256:<hex>`. */
    val content: String = "",
    val size: Long = 0,
    val addedAt: Long = 0,
    val hasArt: Boolean = false,
    val kept: Boolean = false,
    /** This person's own favourite, as the server last said. */
    val favorite: Boolean = false,
)

/** What the screens show: the shared spaces, and whether the server answers now (offline, the lists are the last snapshots and only kept files play). */
data class SharedState(val spaces: List<SharedSpace> = emptyList(), val online: Boolean = false, val refreshedAt: Long? = null)

/** An action on a shared item needs the server and it is not reachable. */
class SharedNeedsServer : RuntimeException("Needs the server.")

internal const val SHARED_SPARE_BYTES = 256L * 1024 * 1024
private const val PAGE = 2000

/** The hex of a `sha256:<hex>` content id, or null. */
internal fun contentHex(content: String): String? {
    if (content.length != 71 || !content.startsWith("sha256:")) return null
    val hex = content.substring(7)
    return hex.takeIf { h -> h.all { it in '0'..'9' || it in 'a'..'f' } }
}

internal fun parseSharedList(o: JSONObject): Pair<String, List<SharedSpace>> {
    val array = o.optJSONArray("spaces") ?: JSONArray()
    val spaces = (0 until array.length()).mapNotNull { i ->
        val s = array.optJSONObject(i) ?: return@mapNotNull null
        val id = s.optString("id").ifEmpty { return@mapNotNull null }
        SharedSpace(id, s.optString("name", id), s.optString("kind"), s.optString("ownerName"), s.optString("level", "view"), s.optInt("count"), s.optLong("bytes"))
    }
    return o.optString("version") to spaces
}

private fun JSONObject.str(name: String): String? = if (has(name) && !isNull(name)) optString(name).ifEmpty { null } else null
private fun JSONObject.int(name: String): Int? = if (has(name) && !isNull(name)) optInt(name) else null

internal fun parseSharedItems(o: JSONObject, spaceId: String): Pair<List<SharedItem>, String?> {
    val array = o.optJSONArray("items") ?: JSONArray()
    val items = (0 until array.length()).mapNotNull { i ->
        val s = array.optJSONObject(i) ?: return@mapNotNull null
        val id = s.optString("id").ifEmpty { return@mapNotNull null }
        SharedItem(
            id, spaceId, s.optString("title", id), s.str("artist"), s.str("album"), s.str("albumArtist"), s.int("track"), s.int("disc"), s.int("year"), s.str("genre"),
            if (s.has("duration") && !s.isNull("duration")) s.optDouble("duration") else null,
            s.optString("media", "other"), s.optString("content"), s.optLong("size"), s.optLong("addedAt"), s.optBoolean("hasArt"), false, s.optBoolean("favorite"),
        )
    }
    return items to o.str("next")
}

private fun itemJson(i: SharedItem) = JSONObject().put("id", i.id).put("title", i.title).put("media", i.media).put("content", i.content).put("size", i.size).put("addedAt", i.addedAt)
    .put("hasArt", i.hasArt).put("favorite", i.favorite).apply {
        i.artist?.let { put("artist", it) }; i.album?.let { put("album", it) }; i.albumArtist?.let { put("albumArtist", it) }; i.track?.let { put("track", it) }
        i.disc?.let { put("disc", it) }; i.year?.let { put("year", it) }; i.genre?.let { put("genre", it) }; i.duration?.let { put("duration", it) }
    }

private fun enc(text: String) = URLEncoder.encode(text, "UTF-8")

/** A name that is safe in a file path for any id. */
private fun safe(id: String) = "i_" + enc(id).replace("%", "_").replace("*", "_")

internal class ServerShared(
    private val dir: File,
    /** False while files should wait (mobile data the person did not allow). */
    private val canMoveFiles: () -> Boolean = { true },
    private val now: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
    private val usable: () -> Long = { dir.apply { mkdirs() }.usableSpace },
) {
    private val lock = Any()
    private val indexFile = File(dir, "index.json")
    private val snapDir = File(dir, "snapshots")
    private val filesDir = File(dir, "files")
    private val partsDir = File(dir, "parts")
    private val artDir = File(dir, "art")

    private var version: String? = null
    private var spaces: List<SharedSpace> = emptyList()
    private var keep: Set<String> = emptySet()
    private var online = false
    private var refreshedAt: Long? = null
    private val snapshots = HashMap<String, List<SharedItem>>()
    private var byId: Map<String, SharedItem>? = null
    private val flow = MutableStateFlow(SharedState())

    val state: StateFlow<SharedState> get() = flow

    init {
        try {
            val o = JSONObject(indexFile.readText(Charsets.UTF_8))
            version = o.optString("version").ifEmpty { null }
            spaces = parseSharedList(o).second
            keep = o.optJSONArray("keep")?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet()
            refreshedAt = if (o.has("refreshedAt")) o.optLong("refreshedAt") else null
        } catch (e: Exception) {
            // nothing saved yet
        }
        flow.value = compose()
    }

    fun setOnline(on: Boolean) {
        synchronized(lock) { online = on }
        flow.value = compose()
    }

    // ---- reading -------------------------------------------------------------------------------------------------

    /** Up to [limit] items of [spaceId] that come after [after] in id order, from the snapshot (offline too). */
    fun items(spaceId: String, after: String? = null, limit: Int = 200): List<SharedItem> {
        val all = snapshot(spaceId)
        val present = presentHexes()
        var from = 0
        if (after != null) {
            var lo = 0
            var hi = all.size
            while (lo < hi) {
                val mid = (lo + hi) ushr 1
                if (all[mid].id.compareTo(after) <= 0) lo = mid + 1 else hi = mid
            }
            from = lo
        }
        return all.subList(from, minOf(all.size, from + limit.coerceAtLeast(0))).map { it.copy(kept = isKept(it, present)) }
    }

    /** One item by id, from any snapshot. */
    fun item(itemId: String): SharedItem? = index()[itemId]

    /** The file of [itemId] when this phone holds it (it plays offline). */
    fun keptFile(itemId: String): File? {
        val item = item(itemId) ?: return null
        val hex = contentHex(item.content) ?: return null
        return File(filesDir, hex).takeIf { it.isFile && it.length() == item.size }
    }

    /** Bytes of every kept file: counted with "Always on this phone". */
    fun keptBytes(): Long = filesDir.listFiles()?.sumOf { it.length() } ?: 0L

    private fun isKept(item: SharedItem, present: Map<String, Long>): Boolean = contentHex(item.content)?.let { present[it] == item.size } == true

    private fun presentHexes(): Map<String, Long> = filesDir.listFiles()?.associate { it.name to it.length() } ?: emptyMap()

    private fun snapshot(spaceId: String): List<SharedItem> = synchronized(lock) {
        snapshots.getOrPut(spaceId) {
            try {
                val a = JSONObject(File(snapDir, safe(spaceId) + ".json").readText(Charsets.UTF_8)).getJSONArray("items")
                parseSharedItems(JSONObject().put("items", a), spaceId).first
            } catch (e: Exception) {
                emptyList()
            }
        }
    }

    private fun index(): Map<String, SharedItem> = synchronized(lock) {
        byId ?: HashMap<String, SharedItem>().also { m -> spaces.forEach { s -> snapshot(s.id).forEach { m[it.id] = it } } }.also { byId = it }
    }

    // ---- choices -------------------------------------------------------------------------------------------------

    /** "Keep on this phone" for one shared space. Turning it off removes its files at once (unless another kept space has the same content). */
    fun setKeep(spaceId: String, on: Boolean) {
        synchronized(lock) {
            if (spaces.none { it.id == spaceId }) return
            keep = if (on) keep + spaceId else keep - spaceId
            persist()
        }
        if (!on) collect()
        flow.value = compose()
    }

    /** Removes everything copied from the server; with [rememberKept] (Pause) the spaces chosen to be kept come back with the next pass. */
    fun clear(rememberKept: Boolean = false) {
        synchronized(lock) {
            version = null; spaces = emptyList(); snapshots.clear(); byId = null; refreshedAt = null
            if (!rememberKept) keep = emptySet()
            dir.deleteRecursively()
            if (keep.isNotEmpty()) persist()
        }
        flow.value = compose()
    }

    // ---- one pass ------------------------------------------------------------------------------------------------

    /** Refreshes the list when the server says it changed, then brings down the files of the kept spaces. Returns the files still to come. */
    fun pass(client: PeerHttp, cancelled: () -> Boolean): Int {
        refreshList(client, cancelled)
        val left = if (cancelled()) 0 else keepFiles(client, cancelled)
        collect()
        flow.value = compose()
        return left
    }

    private fun refreshList(client: PeerHttp, cancelled: () -> Boolean) {
        val had = synchronized(lock) { version }
        val headers = if (had != null) mapOf("if-none-match" to had) else emptyMap()
        val body = client.request("GET", "/api/v1/sync/shared", headers = headers, timeoutMs = 20_000).use { r ->
            when (r.code) {
                304 -> { synchronized(lock) { refreshedAt = now(); persist() }; return }
                // an older server has no shared spaces: what is held stays as it is
                404 -> return
                200 -> String(r.body?.bytes() ?: ByteArray(0), Charsets.UTF_8)
                else -> throw PeerHttpError(r.code, "shared", "The server answered ${r.code}.")
            }
        }
        val (newVersion, listed) = parseSharedList(JSONObject(body))
        val old = synchronized(lock) { spaces.map { it.id } }
        (old - listed.map { it.id }.toSet()).forEach { revoke(it) }
        val kept = ArrayList<SharedSpace>()
        for (s in listed) {
            if (cancelled()) return
            val items = try { fetchItems(client, s.id, cancelled) ?: return } catch (e: PeerHttpError) {
                if (e.status == 404) { revoke(s.id); continue } else throw e
            }
            write(s.id, items)
            kept += s
        }
        synchronized(lock) {
            spaces = kept
            keep = keep.filterTo(HashSet()) { id -> kept.any { it.id == id } }
            version = newVersion.ifEmpty { null }
            refreshedAt = now()
            byId = null
            persist()
        }
        log("shared: ${kept.size} spaces listed")
    }

    /** Every page of one space; null when cancelled part way. */
    private fun fetchItems(client: PeerHttp, spaceId: String, cancelled: () -> Boolean): List<SharedItem>? {
        val out = ArrayList<SharedItem>()
        var after: String? = null
        while (true) {
            if (cancelled()) return null
            val o = client.json("GET", "/api/v1/sync/shared/${enc(spaceId)}/items?limit=$PAGE" + (after?.let { "&after=${enc(it)}" } ?: ""), timeoutMs = 60_000)
            val (items, next) = parseSharedItems(o, spaceId)
            out += items
            if (next == null || next == after || items.isEmpty()) break
            after = next
        }
        return out.sortedBy { it.id }
    }

    private fun write(spaceId: String, items: List<SharedItem>) {
        snapDir.mkdirs()
        val a = JSONArray().also { arr -> items.forEach { arr.put(itemJson(it)) } }
        writeLocalAtomic(File(snapDir, safe(spaceId) + ".json"), JSONObject().put("items", a).toString().toByteArray(Charsets.UTF_8))
        synchronized(lock) { snapshots[spaceId] = items; byId = null }
    }

    /** The space is not shared with this person any more: its snapshot, art and files go now. */
    private fun revoke(spaceId: String) {
        val items = snapshot(spaceId)
        items.forEach { File(artDir, safe(it.id)).delete() }
        synchronized(lock) {
            spaces = spaces.filter { it.id != spaceId }
            keep = keep - spaceId
            snapshots.remove(spaceId); byId = null
            persist()
        }
        File(snapDir, safe(spaceId) + ".json").delete()
        collect()
        log("shared: a space was taken back; its list and files were removed")
    }

    private fun wantedItems(): List<SharedItem> {
        val ids = synchronized(lock) { spaces.map { it.id }.filter { it in keep } }
        return ids.flatMap { snapshot(it) }
    }

    /** Files nothing keeps any more go: other spaces' content stays. */
    private fun collect() {
        val wanted = wantedItems().mapNotNullTo(HashSet()) { contentHex(it.content) }
        filesDir.listFiles()?.forEach { if (it.name !in wanted) it.delete() }
        partsDir.listFiles()?.forEach { if (it.name.removeSuffix(".part") !in wanted) it.delete() }
        val known = index().keys.mapTo(HashSet()) { safe(it) }
        artDir.listFiles()?.forEach { if (it.name !in known) it.delete() }
    }

    private fun keepFiles(client: PeerHttp, cancelled: () -> Boolean): Int {
        val seen = HashSet<String>()
        val todo = wantedItems().filter { i -> contentHex(i.content)?.let { seen.add(it) } == true }
        val present = presentHexes()
        var left = 0
        val move = canMoveFiles()
        for (item in todo) {
            val hex = contentHex(item.content) ?: continue
            if (present[hex] == item.size) continue
            if (cancelled()) { left++; continue }
            if (!move || usable() - SHARED_SPARE_BYTES < item.size) { left++; continue }
            if (!download(client, item, hex, cancelled)) left++
        }
        return left
    }

    /** True when the file is now in place; a file that is not complete or not right is not kept. */
    private fun download(client: PeerHttp, item: SharedItem, hex: String, cancelled: () -> Boolean): Boolean {
        partsDir.mkdirs(); filesDir.mkdirs()
        val part = File(partsDir, "$hex.part")
        if (part.length() > item.size) part.delete()
        val have = part.length()
        val headers = if (have > 0) mapOf("range" to "bytes=$have-") else emptyMap()
        client.request("GET", "/v1/revisions/$hex?item=${enc(item.id)}", headers = headers, timeoutMs = 120_000).use { response ->
            when (response.code) {
                200, 206 -> FileOutputStream(part, response.code == 206).use { out ->
                    val input = response.body!!.byteStream()
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelled()) return false
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                    }
                }
                404, 416 -> { if (response.code == 416) part.delete(); return false }
                else -> throw PeerHttpError(response.code, "download", "The server answered ${response.code}.")
            }
        }
        if (part.length() != item.size || sha256Of(part) != hex) {
            part.delete()
            return false
        }
        Files.move(part.toPath(), File(filesDir, hex).toPath(), StandardCopyOption.REPLACE_EXISTING)
        return true
    }

    private fun sha256Of(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    // ---- art and actions -------------------------------------------------------------------------------------------

    /** The cover of [itemId]: the cached file, else fetched now when [client] is given. Null when there is none. */
    fun art(itemId: String, client: PeerHttp?): File? {
        val item = item(itemId)
        if (item == null || !item.hasArt) return null
        val file = File(artDir, safe(itemId))
        if (file.isFile) return file
        client ?: return null
        return try {
            client.request("GET", "/api/v1/sync/shared/art/${enc(itemId)}", timeoutMs = 20_000).use { r ->
                if (r.code != 200) return null
                val bytes = r.body!!.byteStream().let { ServerClient.readLimited(it, 8 * 1024 * 1024) }
                artDir.mkdirs()
                writeLocalAtomic(file, bytes)
                file
            }
        } catch (e: java.io.IOException) {
            null
        }
    }

    /** A request as the person: favourite, add to a playlist. */
    fun request(client: PeerHttp?, request: JSONObject) {
        client ?: throw SharedNeedsServer()
        try {
            client.json("POST", "/api/v1/request", JSONObject().put("request", request), timeoutMs = 20_000)
        } catch (e: java.io.IOException) {
            throw SharedNeedsServer()
        }
        if (request.optString("op") == "libraryFavorite") setFavorite(request.optString("id"), request.optBoolean("favorite"))
    }

    /** The snapshot shows the new heart at once, without waiting for the next pull. */
    private fun setFavorite(itemId: String, on: Boolean) {
        val space = index()[itemId]?.spaceId ?: return
        write(space, snapshot(space).map { if (it.id == itemId) it.copy(favorite = on) else it })
    }

    // ---- state ---------------------------------------------------------------------------------------------------

    private fun compose(): SharedState {
        val (list, on, at) = synchronized(lock) { Triple(spaces, online, refreshedAt) }
        val present = presentHexes()
        val kept = synchronized(lock) { keep }
        val rows = list.map { s ->
            val mine = if (present.isNotEmpty()) snapshot(s.id).filter { isKept(it, present) } else emptyList()
            s.copy(keep = s.id in kept, kept = mine.size, keptBytes = mine.sumOf { it.size })
        }
        return SharedState(rows, on, at)
    }

    private fun persist() {
        dir.mkdirs()
        val o = JSONObject().put("v", 1).put("keep", JSONArray(keep.sorted())).apply {
            version?.let { put("version", it) }; refreshedAt?.let { put("refreshedAt", it) }
            put("spaces", JSONArray().also { a ->
                spaces.forEach { s -> a.put(JSONObject().put("id", s.id).put("name", s.name).put("kind", s.kind).put("ownerName", s.ownerName).put("level", s.level).put("count", s.count).put("bytes", s.bytes)) }
            })
        }
        writeLocalAtomic(indexFile, o.toString().toByteArray(Charsets.UTF_8))
    }
}
