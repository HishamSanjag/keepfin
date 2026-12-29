package app.keepfin.server

import app.keepfin.core.copies.DesiredEntry
import app.keepfin.core.copies.Holds
import app.keepfin.core.copies.KeptFile
import app.keepfin.core.copies.Tier
import app.keepfin.core.copies.companionOfEntry
import app.keepfin.core.copies.evictionOrder
import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderError
import app.keepfin.folder.parentOf
import app.keepfin.folder.sql.KeepContext
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.URLEncoder
import java.security.MessageDigest
import org.json.JSONObject

// Files between this phone and the server, after the segments: what the keep rules want comes down (hash-checked, resumable), what only
// this phone holds goes up (507: no room on the server), and automatic files over the cap are removed least recently played first, but only
// when the server confirms it holds the same content. Nothing the person chose to keep, and nothing only this phone holds, is ever removed.
// Which items to keep and in which order to remove them is the core's (Holds, autoPicks via CopiesSql, evictionOrder).

private const val SPARE_BYTES = 256L * 1024 * 1024
/** The server reads a whole file from a slow disk. */
private const val READ_TIMEOUT_MS = 15 * 60_000L
private val CONTENT = Regex("^sha256:([0-9a-f]{64})$")

/** A file this phone holds under its own placement. */
internal class HeldFile(val itemId: String, val path: String, val contentId: String, val bytes: Long, val space: String?, val lastPlayedAtMs: Long?)

/** What the files step needs of the open library; the repository fills it on the phone, tests fill it in memory. */
internal interface ServerFilesPort {
    val folder: FolderAccess

    /** Where the library's pictures are in the folder. */
    val artDir: String get() = ".keepfin/art"

    /** The keep set for [holds]: every wanted file and the path it goes to (an item this phone did not place takes another replica's path). */
    fun desired(holds: Holds, keep: KeepContext): List<DesiredEntry>
    fun held(): List<HeldFile>
    fun spaceFolders(): Map<String, String>

    /** Items made by downloads on this phone: the automatic tier ranks them first. */
    fun downloadedHere(): Set<String>

    /** Sets, or with null takes away, this phone's placement of [itemId]. */
    fun place(itemId: String, path: String?)

    /** Files this phone placed for items that were deleted (a sync brought the deletion), with the paths they still stand at. */
    fun heldDeleted(): List<HeldDeleted> = emptyList()

    /** Moves the file of a deleted item to the phone's Trash (30 days), the same place a local delete puts it. Never destroys it. */
    fun toTrash(d: HeldDeleted) {}
}

/** A file this phone holds for an item that was deleted. */
internal class HeldDeleted(val itemId: String, val path: String, val record: ByteArray? = null)

/** What removing files from this phone did: [removed] files and their [bytes]; [refused] were kept, not confirmed elsewhere, or failed. */
class RemoveOutcome(val removed: Int, val bytes: Long, val refused: Int)

class FilesOutcome(val downloaded: Int, val uploaded: Int, val evicted: Int, val pending: Int, val trashed: Int = 0)

/** An item whose file the server would not take for lack of room. */
class NoRoom(val itemId: String, val message: String)

internal class ServerFiles(
    private val port: ServerFilesPort,
    private val keep: () -> KeepRules,
    private val partsDir: File,
    /** False while files should wait (mobile data the person did not allow). */
    private val canMoveFiles: () -> Boolean = { true },
    private val now: () -> Long = System::currentTimeMillis,
    private val log: (String) -> Unit = {},
    /** Items the server made for this phone's own download requests (they rank first in the automatic tier, with the phone's own downloads). */
    private val downloadedOnServer: () -> Set<String> = { emptySet() },
    /** Items let go of, and items wanted once (plan FILES-AND-PLACES R3). */
    private val choices: HeldChoices = HeldChoices(),
    /** Called while a file comes, at most twice a second, so the screens can show the progress. */
    private val onProgress: () -> Unit = {},
) {
    private val known = HashSet<String>() // content the server was seen to hold
    private val refused = HashSet<String>() // content the server refused for a reason that will not change
    private val noRoom = LinkedHashMap<String, NoRoom>()

    fun notOnServer(): List<NoRoom> = synchronized(noRoom) { noRoom.values.toList() }

    /** Items this phone holds that the server does not yet (set by the last files step). */
    @Volatile private var waiting: Set<String> = emptySet()

    fun waitingUpload(): Set<String> = waiting

    /** Items whose file is coming to this phone now, with the percent (-1 when not known yet). */
    private val comingNow = java.util.concurrent.ConcurrentHashMap<String, Int>()
    private val runLock = Any()
    @Volatile private var lastProgressAt = 0L

    fun coming(): Map<String, Int> = HashMap(comingNow)

    fun run(client: PeerHttp, cancelled: () -> Boolean): FilesOutcome = synchronized(runLock) {
        try { runPass(client, cancelled) } finally { comingNow.clear() }
    }

    private fun runPass(client: PeerHttp, cancelled: () -> Boolean): FilesOutcome {
        val trashed = trashDeleted(cancelled)
        val rules = keep()
        val once = choices.once()
        val holds = rules.copy(items = rules.items + once).holds(port.folder.freeBytes())
        var held = port.held()
        val heldIds = held.mapTo(HashSet()) { it.itemId }
        val letGo = choices.released()
        // what the person or the automatic tier let go of stays away until it is kept or got again
        val wanted = port.desired(holds, KeepContext(port.downloadedHere() + downloadedOnServer(), now(), anyPlacement = true))
            .filter { it.itemId !in letGo || it.itemId in rules.items || it.itemId in once }
        if (canMoveFiles()) for (e in wanted) if (e.itemId !in heldIds) comingNow[e.itemId] = -1
        if (comingNow.isNotEmpty()) onProgress()
        var downloaded = 0
        var left = 0
        val move = canMoveFiles()
        val placed = HashSet<String>()
        val heldPaths = held.mapTo(HashSet()) { it.path.lowercase() }
        for (e in wanted) {
            if (cancelled()) break
            val hex = CONTENT.matchEntire(e.contentId)?.groupValues?.get(1) ?: continue
            val standing = port.folder.stat(e.path)
            if (standing?.isDirectory == false) {
                // published but never placed (the app was stopped between the two): the same content is this item's file
                if (e.itemId !in heldIds && companionOfEntry(e.revisionOp) == null && standing.size == e.bytes && e.path.lowercase() !in heldPaths && sha256Of(e.path) == hex && placed.add(e.itemId)) {
                    port.place(e.itemId, e.path)
                    comingNow.remove(e.itemId)
                }
                continue
            }
            val free = port.folder.freeBytes()
            if (!move || (free != null && free - SPARE_BYTES < e.bytes)) { left++; continue }
            if (download(client, hex, e.bytes, e.path, cancelled, e.itemId)) {
                downloaded++
                if (e.itemId !in heldIds && companionOfEntry(e.revisionOp) == null && placed.add(e.itemId)) port.place(e.itemId, e.path)
            } else left++
        }
        if (downloaded > 0 || placed.isNotEmpty()) held = port.held()
        if (once.isNotEmpty()) choices.arrived(held.mapTo(HashSet()) { it.itemId }.filter { it in once })

        var uploaded = 0
        if (move) {
            val folders = port.spaceFolders()
            for (h in held) {
                if (cancelled()) break
                val hex = CONTENT.matchEntire(h.contentId)?.groupValues?.get(1) ?: continue
                if (hex in known || hex in refused) continue
                val stat = port.folder.stat(h.path)
                if (stat == null || stat.isDirectory || stat.size != h.bytes) continue
                when (upload(client, h, hex, serverPlacement(h.path, folders[h.space.orEmpty()]))) {
                    Upload.Sent -> uploaded++
                    Upload.Have, Upload.NoRoom, Upload.Refused -> {}
                    Upload.Later -> {}
                }
            }
        }
        waiting = held.filter { h -> CONTENT.matchEntire(h.contentId)?.groupValues?.get(1)?.let { it !in known && it !in refused } == true }.mapTo(HashSet()) { it.itemId }
        left += held.count { h -> CONTENT.matchEntire(h.contentId)?.groupValues?.get(1)?.let { it !in known && it !in refused && !noRoom.containsKey(h.itemId) } == true }

        val evicted = if (cancelled()) 0 else evict(client, holds, held, wanted)
        synchronized(noRoom) { noRoom.keys.retainAll(held.mapTo(HashSet()) { it.itemId }) }
        return FilesOutcome(downloaded, uploaded, evicted, left, trashed)
    }

    /** A deletion a sync brought: the file this phone holds for that item goes to the Trash, whether or not the server ever had it. Nothing re-adds it. */
    private fun trashDeleted(cancelled: () -> Boolean): Int {
        var moved = 0
        val deleted = port.heldDeleted()
        if (deleted.isEmpty()) return 0
        // a new item may stand where a deleted one did (deleted, then downloaded again): that file is not the deleted one's
        val live = port.held().mapTo(HashSet()) { it.path.lowercase() }
        for (d in deleted) {
            if (cancelled()) break
            try {
                if (d.path.lowercase() !in live && port.folder.stat(d.path)?.isDirectory == false) {
                    port.toTrash(d)
                    moved++
                }
                port.place(d.itemId, null)
            } catch (e: FolderError) {
                log("a file of a deleted item could not be moved to the Trash: ${e.message}")
            }
        }
        return moved
    }

    /** Over the cap, only confirmed files go, oldest first; picked ones count against it but stay, got ones stay outside it. */
    private fun evict(client: PeerHttp, holds: Holds, held: List<HeldFile>, wanted: List<DesiredEntry>): Int {
        val auto = holds.auto ?: return 0
        if (holds.all) return 0
        val always = port.desired(holds.copy(auto = null), KeepContext(nowMs = now())).mapTo(HashSet()) { it.itemId }
        val picked = wanted.filter { it.tier == Tier.Auto && companionOfEntry(it.revisionOp) == null }.distinctBy { it.itemId }.associate { it.itemId to it.bytes }
        val room = maxOf(0L, auto.capBytes - picked.values.sum())
        val got = choices.kept()
        val loose = held.filter { it.itemId !in always && it.itemId !in got }
        if (loose.filter { it.itemId !in picked }.sumOf { it.bytes } <= room) return 0
        val files = loose.map { KeptFile(it.path, it.itemId, it.contentId, it.bytes, if (it.itemId in picked) Tier.Always else Tier.Auto, it.lastPlayedAtMs) }
        val hexOf = { f: KeptFile -> CONTENT.matchEntire(f.contentId)?.groupValues?.get(1) }
        val confirmed = files.filter { f -> hexOf(f)?.let { it in known } == true }.mapTo(HashSet()) { it.contentId }
        var removed = 0
        for (f in evictionOrder(files, room, confirmed)) {
            // what was seen earlier may be gone since, here or there: both files are read right before this one goes
            val hex = hexOf(f) ?: continue
            if (!serverHas(client, hex, read = true)) { known.remove(hex); continue }
            if (sha256Of(f.path) != hex) continue
            try {
                port.folder.remove(f.path)
                port.place(f.itemId, null)
                choices.release(listOf(f.itemId))
                removed++
            } catch (e: FolderError) {
                log("a file could not be removed: ${e.message}")
            }
        }
        return removed
    }

    /** Whether the server holds this content now. With [read] it reads the whole file to be sure, as before a removal. */
    private fun serverHas(client: PeerHttp, hex: String, read: Boolean = false): Boolean = try {
        client.request("HEAD", "/v1/revisions/$hex" + if (read) "?read=1" else "", timeoutMs = if (read) READ_TIMEOUT_MS else 15_000).use { it.code == 200 }
    } catch (e: java.io.IOException) {
        false
    }

    /** True when the file is now in place. A file the server does not have yet is left for a later pass. */
    private fun download(client: PeerHttp, hex: String, bytes: Long, target: String, cancelled: () -> Boolean, itemId: String? = null): Boolean {
        partsDir.mkdirs()
        val part = File(partsDir, "$hex.part")
        if (part.length() > bytes) part.delete()
        val have = part.length()
        val headers = if (have > 0) mapOf("range" to "bytes=$have-") else emptyMap()
        client.request("GET", "/v1/revisions/$hex", headers = headers, timeoutMs = 120_000).use { response ->
            when (response.code) {
                200, 206 -> FileOutputStream(part, response.code == 206).use { out ->
                    val input = response.body!!.byteStream()
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelled()) return false
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        if (itemId != null) progress(itemId, part.length(), bytes)
                    }
                }
                404, 416 -> { if (response.code == 416) part.delete(); return false }
                else -> throw PeerHttpError(response.code, "download", "The server answered ${response.code}.")
            }
        }
        if (part.length() != bytes || sha256Of(part) != hex) {
            part.delete() // a wrong file is never kept; the next pass starts again
            return false
        }
        if (port.folder.stat(target) != null) {
            part.delete() // something took the place meanwhile: never write over it, and only the next pass may call it this item's
            return false
        }
        port.folder.mkdirs(parentOf(target))
        try {
            FileInputStream(part).use { port.folder.publishFrom(target, it) }
        } catch (e: FolderError.NameConflict) {
            part.delete() // the same: taken meanwhile
            return false
        }
        part.delete()
        return true
    }

    private fun progress(itemId: String, have: Long, bytes: Long) {
        if (bytes <= 0) return
        comingNow[itemId] = (have * 100 / bytes).toInt().coerceIn(0, 99)
        val t = now()
        if (t - lastProgressAt >= 500) { lastProgressAt = t; onProgress() }
    }

    /** True when the server holds this content: seen before, or answered now. */
    private fun serverConfirms(client: PeerHttp, hex: String): Boolean {
        if (hex in known) return true
        if (!serverHas(client, hex)) return false
        known.add(hex)
        return true
    }

    /**
     * "Remove from this phone" (plan R4): each file goes only when the server confirms it holds the same content, and never when the item
     * is kept. The placement is cleared and the item is recorded as let go, so no rule brings it back.
     */
    fun removeConfirmed(client: PeerHttp, ids: Collection<String>): RemoveOutcome {
        val rules = keep()
        val holds = rules.holds(port.folder.freeBytes())
        // only what is marked Keep on this phone (directly, or by its space or playlist) stays; "Keep every file" is the size of the automatic part and a removed file stays let go (plan FILES-AND-PLACES R3)
        val kept = port.desired(holds.copy(all = false, auto = null), KeepContext(nowMs = now())).mapTo(HashSet()) { it.itemId }
        val wanted = ids.toSet()
        var removed = 0
        var bytes = 0L
        var refused = 0
        val gone = ArrayList<String>()
        for (h in port.held()) {
            if (h.itemId !in wanted) continue
            val hex = CONTENT.matchEntire(h.contentId)?.groupValues?.get(1)
            // read again now, here and there: if the server lost the file, or this one was changed, this phone's copy may be the last one
            if (h.itemId in kept || h.itemId in rules.items || hex == null || !serverHas(client, hex, read = true) || sha256Of(h.path) != hex) { refused++; continue }
            known.add(hex)
            try {
                port.folder.remove(h.path)
                port.place(h.itemId, null)
                gone.add(h.itemId)
                removed++
                bytes += h.bytes
            } catch (e: FolderError) {
                log("a file could not be removed: ${e.message}")
                refused++
            }
        }
        if (gone.isNotEmpty()) choices.release(gone)
        return RemoveOutcome(removed, bytes, refused)
    }

    /** The files "Free up space" removes: held here, not kept by a rule, and confirmed on the server. With [apply] false it only counts them. */
    fun freeUp(client: PeerHttp, apply: Boolean): RemoveOutcome {
        val rules = keep()
        val holds = rules.holds(port.folder.freeBytes())
        // the same reading as Remove: "Keep every file" does not protect what Free up lets go
        val kept = port.desired(holds.copy(all = false, auto = null), KeepContext(nowMs = now())).mapTo(HashSet()) { it.itemId }
        val candidates = port.held().filter { it.itemId !in kept }
        if (apply) return removeConfirmed(client, candidates.map { it.itemId })
        var files = 0
        var bytes = 0L
        for (h in candidates) {
            val hex = CONTENT.matchEntire(h.contentId)?.groupValues?.get(1) ?: continue
            if (serverConfirms(client, hex)) { files++; bytes += h.bytes }
        }
        return RemoveOutcome(files, bytes, candidates.size - files)
    }

    private enum class Upload { Sent, Have, NoRoom, Refused, Later }

    private fun upload(client: PeerHttp, h: HeldFile, hex: String, placement: String): Upload {
        if (serverHas(client, hex)) return Upload.Have.also { known.add(hex); synchronized(noRoom) { noRoom.remove(h.itemId) } }
        val response = port.folder.openRead(h.path).use { input ->
            client.request("PUT", "/v1/revisions/$hex?path=${URLEncoder.encode(placement, "UTF-8")}", body = input, contentLength = h.bytes, timeoutMs = 10 * 60_000L)
        }
        response.use {
            val text = String(it.body?.bytes() ?: ByteArray(0), Charsets.UTF_8)
            if (it.code == 200) return Upload.Sent.also { known.add(hex); synchronized(noRoom) { noRoom.remove(h.itemId) } }
            if (it.code == 507) {
                val message = try { JSONObject(text).optString("error") } catch (e: Exception) { "" }
                synchronized(noRoom) { noRoom[h.itemId] = NoRoom(h.itemId, message) }
                return Upload.NoRoom
            }
            if (it.code != 429 && it.code < 500) { refused.add(hex); return Upload.Refused }
            return Upload.Later
        }
    }

    private fun sha256Of(path: String): String? = try {
        port.folder.openRead(path).use { sha256Of(it) }
    } catch (e: FolderError) {
        null
    }

    private fun sha256Of(file: File): String = FileInputStream(file).use { sha256Of(it) }

    private fun sha256Of(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        input.let {
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}

/** Where the server keeps a file: inside the folder of the item's space there (it takes nothing outside its person's spaces). */
internal fun serverPlacement(placement: String, folder: String?): String =
    if (folder.isNullOrEmpty() || placement == folder || placement.startsWith("$folder/")) placement else "$folder/${placement.substringAfterLast('/')}"
