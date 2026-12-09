package app.keepfin.server

import android.app.Application
import android.os.Build
import android.util.Log
import app.keepfin.JobStatus
import app.keepfin.MediaEngine
import app.keepfin.DownloadOptions
import app.keepfin.FormatRequest
import app.keepfin.cloud.KeystoreBox
import app.keepfin.copies.RepoCopiesLibrary
import app.keepfin.folder.ProfileStore
import app.keepfin.merge.MergeRuntime
import app.keepfin.net.ConnectivityProbe
import app.keepfin.net.NetRuntime
import app.keepfin.ui.components.ArtFiles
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
        val ends = EndTimes(File(app.filesDir, "server/history-ends.json"))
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
                find = { ServerFind({ localAddresses() }, SocketFindLayer).search() },
                separate = { _ -> leaveServerLibrary(app) },
                picturesChanged = { ArtFiles.changed() },
                localFinished = { localHistory(engine, ends) },
                removeLocalHistory = { ids -> ids.forEach { id -> runCatching { engine.remove(id) } } },
                startHere = { url, format, options, space, musicVideo, requestId -> startHere(engine, url, format, options, space, musicVideo, requestId) },
            ),
        )
        ArtFiles.source = { engine.folderLibrary?.copiesBackend()?.let { it.folder to it.artDir } }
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

    /**
     * Leave the server, the library part (same as Windows): this phone ends with a library of its OWN that holds exactly the items it holds a
     * file for, through a combine into a new empty library. A combine with the server still open for Separate again is ended first, since
     * separating would drop held items that came from the server. Nothing is deleted from disk and nothing changes on the server.
     * Null when done, else words.
     */
    private fun leaveServerLibrary(app: Application): String? {
        val service = MergeRuntime.service(app)
        val journal = service.journals.active()
        if (journal != null && journal.peerDeviceId == SERVER_DEVICE_ID) service.keepCombined()
        val id = try { service.leaveCombine() } catch (e: IllegalStateException) { return e.message }
        waitFor(service, 30 * 60_000L) { it.mergeId == id && it.stage == "active" }?.let { return it }
        return null
    }

    private fun waitFor(service: app.keepfin.merge.MergeService, timeoutMs: Long, done: (app.keepfin.merge.CombineState) -> Boolean): String? {
        val until = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < until) {
            Thread.sleep(500)
            val s = service.state.value
            s.error?.let { return it }
            if (done(s)) return null
            if (s.paused) return "This was paused. Try again."
        }
        return "This took too long. It carries on in the background."
    }

    /** This phone's finished, failed and cancelled downloads as history records. */
    private fun localHistory(engine: MediaEngine, ends: EndTimes): List<HistoryRecord> = engine.jobs.value.mapNotNull { job ->
        if (job.retryAt != null) return@mapNotNull null // it will run again: not an end yet
        val state = when (job.status) { JobStatus.COMPLETED -> "completed"; JobStatus.FAILED -> "failed"; JobStatus.CANCELLED -> "cancelled"; else -> return@mapNotNull null }
        // a finished download carries the library item it became, so the other devices show its cover
        val item = if (state == "completed") engine.folderLibrary?.itemOfJob(job.id) else null
        HistoryRecord(
            id = job.id, url = job.url, state = state, where = "device", ranOn = Build.MODEL ?: "Android", finishedAt = ends.of(job.id, job.completedAt),
            title = job.title.takeIf { it.isNotBlank() && it != job.url }, label = job.label.takeIf { it.isNotBlank() }, size = job.fileSize ?: job.totalBytes,
            error = job.error, platform = "android", startedAt = job.createdAt, kind = job.kind.wire,
            itemId = item, picture = item?.let { "item:$it" },
        )
    }

    @Volatile private var here: app.keepfin.net.EngineJobPort? = null

    /** Runs a request the server could not finish on this phone, as the same download. Words when it could not start. */
    private fun startHere(engine: MediaEngine, url: String, format: org.json.JSONObject, options: org.json.JSONObject?, space: String?, musicVideo: Boolean, requestId: String): String? {
        val port = here ?: synchronized(this) { here ?: app.keepfin.net.EngineJobPort(engine, { false }, { null }, consentBytes = Long.MAX_VALUE).also { here = it } }
        return try { port.create(requestId, url, format, options, space, musicVideo); null } catch (e: Exception) { e.message ?: "The download could not start." }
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
