package app.keepfin.merge

import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderLayout
import app.keepfin.net.JoinFile
import app.keepfin.net.JoinRunner

/** The "device" of a combine into a brand-new empty library on this phone (Leave the server): nothing to ask over a network. */
const val OWN_DEVICE_ID = "own"

object LocalTarget {
    /**
     * Makes the empty library [libraryId] as a records root of the Keepfin folder (the same steps a join takes, without any peer): a join record
     * first, then the records directories. Safe to run again after a crash (the same identity comes back).
     */
    fun create(folder: FolderAccess, layout: FolderLayout, libraryId: String, name: String, now: () -> Long = { System.currentTimeMillis() }, newId: () -> String = { java.util.UUID.randomUUID().toString() }): JoinOutcome {
        val record = JoinRunner.prepare(libraryId, OWN_DEVICE_ID, name, folder, layout, now, newId)
        JoinFile.write(folder, JoinFile.Record(record.libraryId, record.from, record.replicaId, record.actor, record.startedAt, "ready", null, record.name), layout)
        return JoinOutcome(record.replicaId, record.actor, name, "")
    }
}
