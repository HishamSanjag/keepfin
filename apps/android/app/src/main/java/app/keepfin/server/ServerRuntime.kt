package app.keepfin.server

import android.app.Application
import android.os.Build
import android.util.Log
import app.keepfin.MediaEngine
import app.keepfin.DownloadOptions
import app.keepfin.FormatRequest
import app.keepfin.cloud.KeystoreBox
import app.keepfin.copies.RepoCopiesLibrary
import app.keepfin.folder.ProfileStore
import app.keepfin.merge.MergeRuntime
import app.keepfin.net.ConnectivityProbe
import app.keepfin.net.NetRuntime
import java.io.File

// Server mode, the app's side: one [ServerMode] per process, made when the engine is. It wires the live pieces (the open library, the
// profiles, the Combine, the network watcher) and hands the screens [ServerModeApi]. Free of any screen.

object ServerRuntime {
    private const val TAG = "KeepfinServer"
    @Volatile private var mode: ServerMode? = null
    @Volatile private var merge: ServerMergeNet? = null
    @Volatile private var probe: ConnectivityProbe? = null

    /** What the screens use; null before the engine exists. */
    fun api(): ServerModeApi? = mode

    /** Called when the engine is built: makes server mode and, when a server was connected, resumes the link. */
    @Synchronized internal fun attach(app: Application, engine: MediaEngine) {
        if (mode != null) return
        val profiles = ProfileStore(File(app.filesDir, "profiles.json"))
        val network = ConnectivityProbe(app).also { probe = it }
        lateinit var created: ServerMode
        created = ServerMode(
            ServerModeDeps(
                dir = File(app.filesDir, "server"),
                box = KeystoreBox("keepfin-server-v1"),
                deviceName = Build.MODEL ?: "Android",
                current = {
                    val repo = engine.folderLibrary ?: return@ServerModeDeps null
                    val b = repo.copiesBackend()
                    CurrentLibrary(b.libraryId, b.read { it.presentTotals().first == 0L })
                },
                netLibrary = { id -> NetRuntime.libraries().firstOrNull { it.libraryId == id } },
                filesPort = { id ->
                    val repo = engine.folderLibrary
                    val lib = repo?.let { RepoCopiesLibrary(it) }
                    if (repo != null && lib != null && lib.backend().libraryId == id) RepoFilesPort(lib, repo.deviceDirectory) else null
                },
                holds = { id -> profiles.load().profiles.firstOrNull { it.libraryId == id }?.name },
                combinePreview = { MergeRuntime.service(app).combinePreview(SERVER_DEVICE_ID) },
                combineStart = { keepMine -> MergeRuntime.service(app).combineStart(SERVER_DEVICE_ID, keepMine) },
                combineCancel = { MergeRuntime.service(app).combineCancel() },
                networkUp = { network.isUp() },
                metered = { network.isMetered() },
                log = { Log.i(TAG, it) },
            ),
        )
        mode = created
        merge = ServerMergeNet(created, { id -> profiles.load().profiles.firstOrNull { it.libraryId == id }?.name }, { id -> NetRuntime.libraries().firstOrNull { it.libraryId == id } })
        SharedPlayback.store = created.sharedModel()
        ServerPlayback.streamer = { created.liveClient()?.let { ServerStreamer(it) } }
        ServerPlayback.connected = { created.state.value.let { it.canStream && !it.needsCombine } }
        ServerPlayback.configured = { created.connection() != null }
        ServerPlayback.lastSeen = { created.lastSeen() }
        network.onChange { created.networkChanged() }
        if (File(app.filesDir, "server/server.json").isFile) Thread { runCatching { created.start() }.onFailure { Log.w(TAG, "server mode could not start", it) } }.also { it.isDaemon = true }.start()
    }

    /** The server as the other device of a Combine (see [app.keepfin.merge.AndroidMergeEnv]). */
    internal fun mergeNet(): ServerMergeNet? = merge

    /**
     * A download the engine was asked for: it goes to the server when one is connected, reachable and the person did not choose this
     * phone; false means the phone downloads it itself (offline, or with the setting on). [musicVideo]: also keep the song's music video;
     * [joinPlaylist]: add the item to that playlist.
     */
    internal fun enqueue(url: String, format: FormatRequest, options: DownloadOptions, space: String?, musicVideo: Boolean = false, joinPlaylist: String? = null): Boolean {
        val m = mode ?: return false
        if (m.connection() == null) return false
        return runCatching { m.enqueueOnServer(url, app.keepfin.ui.devices.formatJson(format), app.keepfin.ui.devices.optionsJson(options), space, musicVideo, joinPlaylist) }.getOrDefault(false)
    }

    /** The selected entries of a collection, one request each. False: the phone downloads them itself. */
    internal fun enqueueMany(downloads: List<ServerDownload>): Boolean {
        val m = mode ?: return false
        if (m.connection() == null) return false
        return runCatching { m.enqueueOnServer(downloads) }.getOrDefault(false)
    }
}
