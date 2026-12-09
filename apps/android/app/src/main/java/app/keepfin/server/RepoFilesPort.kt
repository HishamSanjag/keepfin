package app.keepfin.server

import app.keepfin.copies.CopiesLibrary
import app.keepfin.core.copies.DesiredEntry
import app.keepfin.core.copies.Holds
import app.keepfin.core.sync.JNull
import app.keepfin.core.sync.JStr
import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderError
import app.keepfin.folder.OpDraft
import app.keepfin.folder.sql.KeepContext
import java.io.File
import org.json.JSONObject
import app.keepfin.core.library.LibItem
import app.keepfin.folder.sql.DeletedHeld
import app.keepfin.folder.sql.deletedRecords
import app.keepfin.library.repo.TrashInfo

// [ServerFilesPort] over the phone's library repository: the keep set and the held files are reads of the library's tables (CopiesSql),
// a placement is an `item.place` operation of this phone's replica.

internal class RepoFilesPort(private val lib: CopiesLibrary, private val deviceDir: File) : ServerFilesPort {
    private val b get() = lib.backend()

    override val folder: FolderAccess get() = b.folder
    override val artDir: String get() = b.artDir

    override fun desired(holds: Holds, keep: KeepContext): List<DesiredEntry> = b.read { it.desiredEntries(b.replicaId, holds, keep = keep).toList() }

    override fun held(): List<HeldFile> = b.read { it.placedFiles(b.replicaId) }.map { HeldFile(it.id, it.path, it.content, it.size, it.space, it.lastPlayedAtMs) }

    override fun spaceFolders(): Map<String, String> = b.read { it.spaceFolders() }

    /** The jobs of this phone's own downloads and the items they became (device-only `job-items.json`). */
    override fun downloadedHere(): Set<String> = try {
        val json = JSONObject(File(deviceDir, "job-items.json").readText(Charsets.UTF_8))
        json.keys().asSequence().map { json.getString(it) }.toSet()
    } catch (e: Exception) {
        emptySet()
    }

    override fun heldDeleted(): List<HeldDeleted> {
        val rows = b.read { it.placedDeleted(b.replicaId) }
        val items = if (rows.isEmpty()) emptyMap() else b.read { it.deletedRecords(rows.map { r -> r.id }, b.replicaId) }
        return rows.map { HeldDeleted(it.id, it.path, trashRecord(it, items[it.id], System.currentTimeMillis())) }
    }

    /** Into `trash/<item id>/` of the library, where a local delete puts it, with the same `item.json` so the Trash page can restore it. */
    override fun toTrash(d: HeldDeleted) {
        val dir = "${b.trashDir}/${d.itemId}"
        val name = d.path.substringAfterLast('/')
        b.folder.mkdirs(dir)
        if (!b.folder.moveInto(d.path, dir)) {
            val size = b.folder.stat(d.path)?.size ?: return
            val result = b.folder.openRead(d.path).use { b.folder.publishFrom("$dir/$name", it) }
            // the original goes only after the copy is read back the same size
            if (result.size != size) { b.folder.remove("$dir/$name"); throw FolderError.Io("The copy in the Trash did not match. Nothing was changed.") }
            b.folder.remove(d.path)
        }
        d.record?.let { b.folder.replace("$dir/item.json", it) }
    }
    override fun place(itemId: String, path: String?) {
        lib.apply(listOf(OpDraft("item.place", mapOf("item" to JStr(itemId), "place" to JStr(b.replicaId), "path" to (path?.let { JStr(it) } ?: JNull)))))
    }
}

/** The `item.json` a local delete writes, built from the deleted item's record as the shared mapping projects it: what the Trash page's Restore needs. */
internal fun trashRecord(row: DeletedHeld, item: LibItem?, deletedAt: Long): ByteArray? {
    item ?: return null
    return TrashInfo(row.id, item.title, row.path, item.space, row.size, item.kind, deletedAt, row.content, emptyList(), item.copy(place = row.path), emptyList()).toBytes()
}