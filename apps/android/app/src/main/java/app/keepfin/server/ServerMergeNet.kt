package app.keepfin.server

import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderLayout
import app.keepfin.merge.JoinOutcome
import app.keepfin.merge.PeerPort
import app.keepfin.net.JoinError
import app.keepfin.net.JoinRunner
import app.keepfin.net.NetLibrary
import app.keepfin.net.Sync

// The server as the "device" of a Combine (device id [SERVER_DEVICE_ID]): the person's library on the server is the library to join, and
// this phone's library is described into it afterwards, so the existing Combine flow runs against a server unchanged. Port of
// packages/engine/server/serverMergeNet.ts. An empty phone library skips the review and just joins ([ServerMode.connect]).

internal const val SERVER_NAME = "Your Keepfin Server"

internal class ServerMergeNet(
    private val mode: ServerMode,
    /** The name under which this phone already holds a library as a profile, if it does. */
    private val holds: (libraryId: String) -> String?,
    private val netLibrary: (libraryId: String) -> NetLibrary?,
    private val sleep: (Long) -> Unit = { Thread.sleep(it) },
) {
    /** The library the server offers (library id, name); null when this phone holds it already. */
    fun offer(): Pair<String, String>? = mode.connection()?.let { c -> if (holds(c.libraryId) == null) c.libraryId to SERVER_NAME else null }

    fun connectedName(): String? = if (mode.isReachable()) SERVER_NAME else null

    fun offerGap(): String? = mode.connection()?.let { c -> if (holds(c.libraryId) != null) "held" else null }

    fun join(libraryId: String, name: String, target: FolderAccess, layout: FolderLayout, cancelled: () -> Boolean, progress: (String, Int) -> Unit): JoinOutcome {
        val client = mode.clientNow() ?: throw JoinError("network", "The server cannot be reached right now.")
        val joined = JoinRunner.run(client, SERVER_DEVICE_ID, libraryId, name, target, cancelled = cancelled, layout = layout) { p -> progress(p.stage, p.segments) }
        return JoinOutcome(joined.replicaId, joined.actor, joined.name, joined.hostActor)
    }

    /** Separate again: the server holds what this phone wrote once its version vector covers the last operation. */
    fun peer(): PeerPort = object : PeerPort {
        override fun reachable(): Boolean = mode.isReachable()

        override fun publishAndWait(libraryId: String, actor: String, seq: Long): Boolean {
            val lib = netLibrary(libraryId) ?: return false
            for (round in 0 until 8) {
                try {
                    val client = mode.clientNow() ?: return false
                    lib.flush()
                    val first = Sync.pull(client, lib)
                    val remote = first.remote
                    if (!first.denied && remote != null) {
                        val (_, denied) = Sync.push(client, lib, remote)
                        if (!denied && (Sync.pull(client, lib).remote?.get(actor) ?: 0L) >= seq) return true
                    }
                } catch (e: Exception) {
                    // the next round asks again
                }
                sleep(750)
            }
            return false
        }

        // the server signs no members, so there is nobody to tell that this actor leaves
        override fun withdraw(libraryId: String, actor: String, cutoffSeq: Long): Boolean = true
    }
}
