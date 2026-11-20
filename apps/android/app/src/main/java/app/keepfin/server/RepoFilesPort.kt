package app.keepfin.server

import app.keepfin.copies.CopiesLibrary
import app.keepfin.core.copies.DesiredEntry
import app.keepfin.core.copies.Holds
import app.keepfin.core.sync.JNull
import app.keepfin.core.sync.JStr
import app.keepfin.folder.FolderAccess
import app.keepfin.folder.OpDraft
import app.keepfin.folder.sql.KeepContext
import java.io.File
import org.json.JSONObject

// [ServerFilesPort] over the phone's library repository: the keep set and the held files are reads of the library's tables (CopiesSql),
// a placement is an `item.place` operation of this phone's replica.

internal class RepoFilesPort(private val lib: CopiesLibrary, private val deviceDir: File) : ServerFilesPort {
    private val b get() = lib.backend()

    override val folder: FolderAccess get() = b.folder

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

    override fun place(itemId: String, path: String?) {
        lib.apply(listOf(OpDraft("item.place", mapOf("item" to JStr(itemId), "place" to JStr(b.replicaId), "path" to (path?.let { JStr(it) } ?: JNull)))))
    }
}
