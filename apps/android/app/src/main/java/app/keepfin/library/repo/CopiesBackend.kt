package app.keepfin.library.repo

import app.keepfin.folder.FolderAccess
import app.keepfin.folder.sql.CopiesSql

/** The Keepfin folder, this device's replica id and the library's id, plus read access to the merge state for copies. */
internal class CopiesBackend(
    val folder: FolderAccess,
    val replicaId: String,
    val libraryId: String,
    /** Where this library keeps what a delete moved out of the way (`trash/<item id>/`). */
    val trashDir: String = ".keepfin/trash",
    /** Where this library keeps its pictures (rt/<item id>.<ext>). */
    val artDir: String = ".keepfin/art",
    private val reader: ((CopiesSql) -> Any?) -> Any?,
) {
    @Suppress("UNCHECKED_CAST")
    fun <T> read(block: (CopiesSql) -> T): T = reader { block(it) } as T
}
