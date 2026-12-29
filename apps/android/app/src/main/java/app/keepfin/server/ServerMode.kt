package app.keepfin.server

import app.keepfin.cloud.SecretBox
import app.keepfin.core.copies.Holds
import app.keepfin.folder.sql.KeepContext
import app.keepfin.folder.writeLocalAtomic
import app.keepfin.merge.CombinePreview
import app.keepfin.net.NetLibrary
import app.keepfin.net.OutgoingJob
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import app.keepfin.net.Sync
import app.keepfin.net.SyncReport
import java.io.File
import java.io.InputStream
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject

// The phone's server mode: the saved sign-in, the link that keeps this phone's copy of the person's library in step with the server, the
// files that go with it, the downloads the server makes, and the way in (a phone with no library items just takes the server's; one with a
// library goes through the Combine review with the server as the other device). Free of Android classes: [ServerRuntime] gives it the live
// pieces. Port of packages/engine/server/serverMode.ts.

/** The library this phone has open as its own. */
internal class CurrentLibrary(val libraryId: String, val isEmpty: Boolean)

internal class ServerModeDeps(
    val dir: File,
    val box: SecretBox,
    val deviceName: String,
    /** The open library of this phone; null while there is no Keepfin folder. */
    val current: () -> CurrentLibrary?,
    /** The open library as the network layer serves it, when it is [libraryId]. */
    val netLibrary: (libraryId: String) -> NetLibrary?,
    val filesPort: (libraryId: String) -> ServerFilesPort?,
    /** The name under which this phone already holds [libraryId] as another library, if it does. */
    val holds: (libraryId: String) -> String?,
    val combinePreview: () -> CombinePreview,
    val combineStart: (keepMine: Boolean) -> Unit,
    val combineCancel: () -> Unit,
    val networkUp: () -> Boolean = { true },
    /** True on mobile data: files wait unless the person allowed them there. */
    val metered: () -> Boolean = { false },
    val log: (String) -> Unit = {},
    val find: () -> List<FoundServer> = { emptyList() },
    /** Leave: gives this phone its own library back when it was combined with the server (Separate again), waiting until done. Null when there is nothing to separate; words when it failed. */
    val separate: (anyway: Boolean) -> String? = { null },
    /** This phone's finished, failed and cancelled downloads, as history records (each is sent to the server once). */
    val localFinished: () -> List<HistoryRecord> = { emptyList() },
    /** A row of this phone's own downloads was removed from the history on another device: remove it here too (never the file; active downloads stay). */
    val removeLocalHistory: (List<String>) -> Unit = {},
    /** Starts a download on this phone from a request the server could not finish; words when it did not start. */
    val startHere: (url: String, format: JSONObject, options: JSONObject?, space: String?, musicVideo: Boolean, requestId: String) -> String? = { _, _, _, _, _, _ -> "Downloads on this phone are not available here." },
    /** New pictures came from the server: cards that had none read again. */
    val picturesChanged: () -> Unit = {},
    val clientFor: (url: String, token: String?) -> PeerHttp = { url, token -> ServerClient(url, token) },
    val enroll: ((String, String, String, String, String) -> Enrolled)? = null,
    val tuning: ServerLinkTuning = ServerLinkTuning(),
    /** The segment exchange (tests replace it). */
    val sync: (PeerHttp, NetLibrary, () -> Boolean) -> SyncReport = { c, l, cancelled -> Sync.library(c, l, cancelled) },
    val now: () -> Long = System::currentTimeMillis,
)

/** Tests make the link quick. */
internal class ServerLinkTuning(val helloTimeoutMs: Long = 5_000, val heartbeatMs: Long = 60_000, val backoffMinMs: Long = 2_000, val backoffMaxMs: Long = 30_000L, val libraryWaitMs: Long = 2_000, val jobsPollMs: Long = 2_000)

internal class ServerMode(private val deps: ServerModeDeps) : ServerModeApi {
    private val account = deps.enroll?.let { ServerAccount(deps.dir, deps.box, enroll = it) } ?: ServerAccount(deps.dir, deps.box)
    private val keepStore = KeepStore(File(deps.dir, "server-keep.json"))
    private val choices = HeldChoices(File(deps.dir, "server-held.json"))
    private val historyStore = HistoryStore(File(deps.dir, "server-history.json"))
    private val photo = ServerPhoto(File(deps.dir, "photo"))
    @Volatile private var backups: List<ServerBackup> = emptyList()
    private val owed = OwedCancels(File(deps.dir, "server-cancels.json"), deps.now)
    private val historyFlow = MutableStateFlow(HistoryState())
    private val settingsFile = File(deps.dir, "server-settings.json")
    private val linked = LinkedLibraries(File(deps.dir, "server-libraries.json"))
    private val flow = MutableStateFlow(ServerModeState())
    private val jobsFlow = MutableStateFlow<List<OutgoingJob>>(emptyList())
    private var conn: ServerConnection? = null
    private var link: ServerLink? = null
    private var serverJobs: ServerJobs? = null
    private var files: ServerFiles? = null
    private var filesPortOf: ServerFilesPort? = null
    @Volatile private var reachable = false
    @Volatile private var token: String? = null
    private var downloadHere = readSetting("downloadHere")
    private var paused = readSetting("paused")
    private val sharedStore = ServerShared(File(deps.dir, "shared"), canMoveFiles = { !deps.metered() }, now = deps.now, log = deps.log)

    override val state: StateFlow<ServerModeState> get() = flow
    override val jobs: StateFlow<List<OutgoingJob>> get() = jobsFlow
    override val shared: StateFlow<SharedState> get() = sharedStore.state
    override val history: StateFlow<HistoryState> get() = historyFlow

    private fun publishHistory() { historyFlow.value = HistoryState(historyStore.records(), historyStore.sent()) }

    override fun jobExtra(requestId: String): ServerJobExtra? = serverJobs?.extra(requestId)

    override fun jobPicture(requestId: String): File? = try { serverJobs?.picture(requestId) } catch (e: ServerSignedOut) { null } catch (e: ServerRemoved) { null }

    override fun jobAction(requestId: String, verb: String): String? {
        val j = serverJobs ?: return "This phone is not using a server."
        return try { j.act(requestId, verb); null } catch (e: java.io.IOException) { "Your server cannot be reached right now." } catch (e: PeerHttpError) { e.message?.takeIf { it.isNotBlank() } ?: "The server did not accept that." } catch (e: ServerSignedOut) { e.message } catch (e: ServerRemoved) { e.message }
    }

    override fun downloadHereInstead(requestId: String): String? {
        val j = serverJobs ?: return "This phone is not using a server."
        val job = j.request(requestId) ?: return "That download is not known any more."
        val started = deps.startHere(job.url, job.format, job.options, job.space, job.musicVideo, requestId)
        if (started != null) return started
        // the same request runs here now; the server is told to stop when it can be reached
        // a cancel that fails (offline, busy, an error) stays owed on disk and is made again on every pass
        owed.add(requestId)
        liveClient()?.let { c -> try { cancelsPass(c) } catch (e: Exception) { deps.log("the server was not told to stop a download: ${e.message}") } }
        j.moveAway(requestId)
        deps.log("a download was moved from the server to this phone")
        return null
    }

    override fun removeHistory(id: String) {
        historyStore.remove(id)
        publishHistory()
        link?.syncNow()
    }

    /** On app start: resumes a saved sign-in. */
    @Synchronized fun start() {
        conn = account.connection()
        token = account.token()
        if (conn != null && token == null) deps.log("the saved server sign-in could not be read")
        if (!paused) {
            linkUp()
            jobsUp()
        }
        emit()
    }

    @Synchronized override fun connect(url: String, person: String, password: String, deviceName: String?): ServerConnectResult {
        val signedOut = conn != null && (token == null || link?.current()?.state == ServerLinkState.SignedOut)
        if (conn != null && !signedOut) throw ServerAccountError("This phone is already connected to a server. Disconnect it first.")
        if (url.isBlank() || person.isBlank() || password.isEmpty()) throw ServerAccountError("Enter the server address, your name and your password.")
        val name = deviceName?.trim()?.takeIf { it.isNotEmpty() }?.take(40) ?: deps.deviceName
        if (signedOut) return signInAgain(url, name, person.trim(), password)
        val cur = deps.current() ?: throw ServerAccountError("Create your Keepfin folder first (Settings › Storage & copies), then connect to the server.")
        val c = account.connect(url, name, person.trim(), password)
        conn = c
        token = account.token()
        reachable = true
        deps.log("signed in to the server as this phone")
        if (cur.libraryId != c.libraryId) {
            deps.holds(c.libraryId)?.let { held ->
                disconnect()
                throw ServerAccountError("This phone already has that library as \"$held\". Open it from Settings, Devices, then connect.")
            }
            linked.owner(c.serverId, cur.libraryId)?.takeIf { it.personId != c.personId }?.let { owner ->
                deps.log("this library belongs to another person on the server: not offering to combine it")
                disconnect()
                throw ServerAccountError(someoneElsesLibrary(owner))
            }
        }
        linkUp()
        jobsUp()
        if (cur.libraryId == c.libraryId) return ServerConnectResult(emit())
        if (cur.isEmpty) {
            // nothing here to lose or to merge: the server's library becomes this phone's
            deps.log("this phone has no library items: taking the server library as its own")
            deps.combineStart(false)
            return ServerConnectResult(emit(), joining = true)
        }
        return ServerConnectResult(emit(), needsCombine = true)
    }

    /** The server signed this phone out: only the sign-in is replaced, everything else goes on. A refusal changes nothing. */
    private fun signInAgain(url: String, name: String, person: String, password: String): ServerConnectResult {
        conn = account.signInAgain(url, name, person, password)
        token = account.token()
        link?.stop()
        link = null
        serverJobs?.close()
        serverJobs = null
        reachable = false
        deps.log("signed in to the server again")
        if (!paused) {
            linkUp()
            jobsUp()
        }
        return emit().let { ServerConnectResult(it, needsCombine = it.needsCombine) }
    }

    override fun findServers(): List<FoundServer> = deps.find()

    override fun syncNow() {
        link?.syncNow()
    }

    /** The phone's network changed: addresses are tried again from the start. */
    fun networkChanged() {
        link?.networkChanged()
    }

    @Synchronized override fun disconnect() {
        link?.stop()
        link = null
        files = null
        filesPortOf = null
        serverJobs?.close()
        serverJobs = null
        sharedStore.clear()
        File(deps.dir, "server-jobs.json").delete()
        jobsFlow.value = emptyList()
        conn = null
        token = null
        reachable = false
        account.disconnect()
        paused = false
        writeSettings()
        choices.clear()
        historyStore.clear()
        photo.clear()
        backups = emptyList()
        owed.clear()
        publishHistory()
        deps.log("disconnected from the server; the library stays on this phone")
        emit()
    }

    @Synchronized override fun pause() {
        if (conn == null || paused) return
        paused = true
        writeSettings()
        link?.stop()
        link = null
        files = null
        filesPortOf = null
        serverJobs?.close()
        serverJobs = null
        sharedStore.clear(rememberKept = true) // a shared space's kept files are not this person's: they leave while paused
        jobsFlow.value = emptyList()
        reachable = false
        deps.log("paused using the server; the sign-in and the library stay, nothing was deleted")
        emit()
    }

    @Synchronized override fun resume() {
        if (conn == null || !paused) return
        paused = false
        writeSettings()
        choices.unhold() // the automatic size applies again
        linkUp()
        jobsUp()
        deps.log("started using the server again")
        emit()
    }

    override fun leave(): String? {
        val c = conn ?: return null
        // the link stops while the library is made over; if that fails it starts again as it was
        val wasPaused = paused
        pause()
        // before a combine the open library is the phone's own: there is nothing to separate
        val problem = if (deps.current()?.libraryId != c.libraryId) null else try { deps.separate(!reachable) } catch (e: Exception) { e.message ?: "That did not work." }
        if (problem != null) {
            if (!wasPaused) resume()
            deps.log("leaving the server stopped: $problem")
            return problem
        }
        runCatching { linked.forget(c.serverId) }
        disconnect()
        deps.log("left the server; this phone's library is its own and nothing was deleted")
        return null
    }

    override fun onlyOnServer(): OnlyOnServer {
        val c = conn ?: return OnlyOnServer()
        val port = deps.filesPort(c.libraryId) ?: return OnlyOnServer()
        return onlyOnServerOf(port).let { OnlyOnServer(it.size.toLong(), it.values.sum()) }
    }

    override fun heldHere(): Long {
        val c = conn ?: return 0
        return deps.filesPort(c.libraryId)?.held()?.mapTo(HashSet()) { it.itemId }?.size?.toLong() ?: 0
    }

    /** Item id to bytes of the items the library lists but this phone holds no file of. */
    private fun onlyOnServerOf(port: ServerFilesPort): Map<String, Long> {
        val here = port.held().mapTo(HashSet()) { it.itemId }
        val out = LinkedHashMap<String, Long>()
        for (e in port.desired(Holds(all = true), KeepContext(nowMs = deps.now(), anyPlacement = true))) {
            if (e.itemId !in here) out[e.itemId] = (out[e.itemId] ?: 0L) + e.bytes
        }
        return out
    }

    override fun getOnlyOnServer(): Int {
        val c = conn ?: return 0
        val port = deps.filesPort(c.libraryId) ?: return 0
        val ids = onlyOnServerOf(port).keys
        if (ids.isEmpty()) return 0
        val client = liveClient() ?: throw IllegalStateException("The server cannot be reached right now. Check that it is on and try again.")
        choices.want(ids, once = true)
        choices.hold(ids) // a pass before the pause that follows must not make room of them
        var left: Int? = null
        try {
            left = filesFor(c.libraryId)?.run(client) { false }?.pending ?: 0
        } finally {
            if (left != 0) choices.unhold() // not pausing after all
        }
        emit()
        return left ?: 0
    }

    override fun getItems(itemIds: List<String>) {
        if (itemIds.isEmpty()) return
        choices.got(itemIds)
        link?.syncNow()
    }

    override fun removeFromPhone(itemIds: List<String>): RemoveOutcome {
        val c = conn ?: return RemoveOutcome(0, 0, itemIds.size)
        val client = liveClient() ?: return RemoveOutcome(0, 0, itemIds.size) // another place must be confirmed first
        val out = filesFor(c.libraryId)?.removeConfirmed(client, itemIds) ?: RemoveOutcome(0, 0, itemIds.size)
        if (out.removed > 0) deps.log("removed ${out.removed} files from this phone; the server still holds them")
        emit()
        return out
    }

    override fun freeUp(apply: Boolean): RemoveOutcome {
        val c = conn ?: return RemoveOutcome(0, 0, 0)
        val client = liveClient() ?: return RemoveOutcome(0, 0, 0)
        val out = filesFor(c.libraryId)?.freeUp(client, apply) ?: RemoveOutcome(0, 0, 0)
        if (apply) {
            deps.log("freed up space: ${out.removed} files removed from this phone; the server still holds them")
            emit()
        }
        return out
    }

    override fun addAddress(url: String): Boolean = account.addAddress(url).also { if (it) { conn = account.connection(); emit() } }

    override fun removeAddress(url: String) {
        account.removeAddress(url)
        conn = account.connection()
        emit()
    }

    override fun combinePreview(): CombinePreview {
        if (conn == null) throw IllegalStateException("Connect to a server first.")
        probe()
        return deps.combinePreview()
    }

    override fun combineStart(keepMine: Boolean) {
        if (conn == null) throw IllegalStateException("Connect to a server first.")
        probe()
        deps.combineStart(keepMine)
    }

    override fun combineCancel() = deps.combineCancel()

    override fun keepUsage(): KeepUsage {
        val c = conn ?: return KeepUsage()
        val sharedBytes = sharedStore.keptBytes()
        val port = deps.filesPort(c.libraryId) ?: return KeepUsage(chosenBytes = sharedBytes)
        val rules = keepStore.get()
        val free = port.folder.freeBytes()
        val holds = rules.holds(free)
        val always = port.desired(holds.copy(auto = null), KeepContext(nowMs = deps.now())).mapTo(HashSet()) { it.itemId }
        val held = port.held()
        val chosen = held.filter { it.itemId in always }.sumOf { it.bytes }
        // kept shared files count as chosen: they are never removed by the automatic tier
        return KeepUsage(chosen + sharedBytes, held.sumOf { it.bytes } - chosen, rules.autoCapBytes ?: defaultAutoCap(free), free)
    }

    override fun keepRules(): KeepRules = keepStore.get()

    override fun setKeepRules(rules: KeepRules) {
        // kept again means no longer let go, for exactly the items the new rule covers
        runCatching { clearLetGoFor(keepStore.get(), rules, conn?.let { deps.filesPort(it.libraryId) }, choices, deps.now()) }
        keepStore.set(rules)
        link?.syncNow() // a new rule shows its effect at once
    }

    override fun setDownloadHere(on: Boolean) {
        downloadHere = on
        writeSettings()
        emit()
    }

    override fun dismissJob(requestId: String) {
        serverJobs?.dismiss(requestId)
    }

    override fun sharedItems(spaceId: String, after: String?, limit: Int): List<SharedItem> = sharedStore.items(spaceId, after, limit)

    override fun setSharedKeep(spaceId: String, on: Boolean) {
        sharedStore.setKeep(spaceId, on)
        if (on) link?.syncNow()
    }

    override fun sharedFavorite(itemId: String, on: Boolean) =
        sharedStore.request(liveClient(), JSONObject().put("op", "libraryFavorite").put("id", itemId).put("favorite", on))

    override fun sharedAddToPlaylist(itemId: String, playlistId: String) =
        sharedStore.request(liveClient(), JSONObject().put("op", "collectionAdd").put("id", playlistId).put("ids", org.json.JSONArray().put(itemId)))

    override fun sharedArt(itemId: String): File? = sharedStore.art(itemId, liveClient())

    internal fun sharedModel(): ServerShared = sharedStore

    /** The server's connection when it answered hello a moment ago (jobs and streaming use it). */
    internal fun liveClient(): PeerHttp? = if (reachable) clientNow() else null

    /** The connection even when the server is off now (the Combine joins through it). */
    internal fun clientNow(): PeerHttp? {
        val c = conn ?: return null
        val t = token ?: return null
        return watched(deps.clientFor(link?.current()?.address ?: c.urls.first(), t))
    }

    /** A refused sign-in met outside the link's own loop ends the link too, so nothing keeps asking. */
    private fun watched(client: PeerHttp): PeerHttp = object : PeerHttp by client {
        override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long) =
            noting { client.request(method, path, json, body, contentLength, headers, timeoutMs) }

        override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long) = noting { client.json(method, path, json, timeoutMs) }

        private fun <T> noting(call: () -> T): T = try {
            call()
        } catch (e: ServerSignedOut) {
            link?.refused(removed = false)
            throw e
        } catch (e: ServerRemoved) {
            link?.refused(removed = true)
            throw e
        }
    }

    internal fun connection(): ServerConnection? = conn
    internal fun isReachable(): Boolean = reachable
    internal fun lastSeen(): Long? = link?.current()?.lastSyncAt

    /** Sends one download to the server when it is reachable and the person did not ask for this phone to download; false: download here. */
    fun enqueueOnServer(url: String, format: JSONObject, options: JSONObject?, space: String?, musicVideo: Boolean = false, joinPlaylist: String? = null): Boolean =
        enqueueOnServer(listOf(ServerDownload(url, format, options, space, musicVideo, joinPlaylist)))

    /** The same for several links (a collection): one request per link, each with its own request id; all or none go to the server. */
    fun enqueueOnServer(downloads: List<ServerDownload>): Boolean {
        val j = serverJobs ?: return false
        if (downloads.isEmpty() || !j.usable(downloadHere)) return false
        j.sendAll(downloads)
        return true
    }

    @Synchronized fun close() {
        serverJobs?.close()
        link?.stop()
    }

    private fun probe() {
        val c = clientNow() ?: throw IllegalStateException("The server cannot be reached right now. Check that it is on and try again.")
        reachable = try {
            c.json("GET", "/v1/hello", timeoutMs = deps.tuning.helloTimeoutMs).optString("serverId").let { it.isEmpty() || conn?.serverId.isNullOrEmpty() || it == conn?.serverId }
        } catch (e: Exception) {
            false
        }
        if (!reachable) throw IllegalStateException("The server cannot be reached right now. Check that it is on and try again.")
    }

    private fun linkUp() {
        val c = conn ?: return
        if (link != null || token == null) return
        if (deps.current()?.libraryId == c.libraryId) runCatching { linked.note(c.serverId, c.libraryId, LibraryOwner(c.personId, c.personName)) }
        link = ServerLink(
            ServerLinkDeps(
                urls = { account.connection()?.urls ?: c.urls },
                serverId = c.serverId,
                clientFor = { url -> deps.clientFor(url, token) },
                library = { deps.netLibrary(c.libraryId) },
                sync = deps.sync,
                afterPass = { client, cancelled -> afterPass(c.libraryId, client, cancelled) },
                answered = { url -> account.prefer(url) },
                onStatus = { status -> onStatus(status) },
                networkUp = deps.networkUp,
                log = deps.log,
                now = deps.now,
                helloTimeoutMs = deps.tuning.helloTimeoutMs,
                heartbeatMs = deps.tuning.heartbeatMs,
                backoffMinMs = deps.tuning.backoffMinMs,
                backoffMaxMs = deps.tuning.backoffMaxMs,
                libraryWaitMs = deps.tuning.libraryWaitMs,
            ),
        ).also { it.start() }
    }

    /** The files step, then the shared spaces; a failure of the shared step is a note, never an offline server. */
    private fun afterPass(libraryId: String, client: PeerHttp, cancelled: () -> Boolean): Int? {
        val files = filesPass(libraryId, client, cancelled)
        deps.filesPort(libraryId)?.let { picturesPass(it, libraryId, client, cancelled) }
        photoPass(client)
        backupsPass(client)
        try { cancelsPass(client) } catch (e: ServerRemoved) { throw e } catch (e: ServerSignedOut) { throw e } catch (e: Exception) { deps.log("cancels not made: ${e.message}") }
        historyPass(client, cancelled)
        val sharedLeft = try {
            sharedStore.pass(client, cancelled)
        } catch (e: ServerRemoved) {
            throw e
        } catch (e: ServerSignedOut) {
            throw e
        } catch (e: Exception) {
            deps.log("shared spaces not refreshed: ${e.message}")
            0
        }
        return if (sharedLeft > 0) (files ?: 0) + sharedLeft else files
    }

    /** The files step of the open library, made once per open library. */
    private fun filesFor(libraryId: String): ServerFiles? {
        val port = deps.filesPort(libraryId) ?: return null
        return synchronized(this) {
            if (files == null || filesPortOf !== port) {
                filesPortOf = port
                files = ServerFiles(
                    port, keep = { keepStore.get() }, partsDir = File(deps.dir, "server-parts"), canMoveFiles = { !deps.metered() }, now = deps.now, log = deps.log,
                    downloadedOnServer = { serverJobs?.downloadedItems().orEmpty() }, choices = choices, onProgress = { emit() },
                )
            }
            files!!
        }
    }

    private fun filesPass(libraryId: String, client: PeerHttp, cancelled: () -> Boolean): Int? {
        val f = filesFor(libraryId) ?: return null
        val outcome = f.run(client, cancelled)
        if (outcome.downloaded > 0 || outcome.evicted > 0) deps.log("files: ${outcome.downloaded} came, ${outcome.uploaded} went, ${outcome.evicted} removed")
        emit()
        return outcome.pending
    }

    /** The history both ways; a failure is a note, never an offline server. */
    private fun historyPass(client: PeerHttp, cancelled: () -> Boolean) {
        try {
            val jobs = serverJobs
            // removed on another device: a server download this phone asked for leaves its list, this phone's own downloads its queue
            HistorySync.run(client, historyStore, deps.localFinished(), cancelled, owns = { jobs?.owns(it) == true }) { ids ->
                val (server, here) = ids.partition { jobs?.owns(it) == true }
                jobs?.forget(server)
                if (here.isNotEmpty()) deps.removeLocalHistory(here)
            }
            publishHistory()
        } catch (e: ServerRemoved) {
            throw e
        } catch (e: ServerSignedOut) {
            throw e
        } catch (e: Exception) {
            deps.log("history not synced: ${e.message}")
        }
    }

    /** The person's photo for the account button; a failure keeps the one shown. */
    private fun photoPass(client: PeerHttp) {
        try {
            if (photo.refresh(client)) emit()
        } catch (e: Exception) {
            deps.log("photo not refreshed: ${e.message}")
        }
    }

    /** Makes the cancels the server still owes for downloads that moved to this phone. */
    private fun cancelsPass(client: PeerHttp) {
        if (owed.pending().isEmpty()) return
        val left = owed.pass { id -> client.request("POST", "/v1/jobs/$id/cancel", json = org.json.JSONObject(), timeoutMs = 30_000).use { it.code } }
        if (left > 0) deps.log("$left cancels are still owed to the server")
    }

    /** The server's backups for the Where list; a failure keeps the known ones. */
    private fun backupsPass(client: PeerHttp) {
        try {
            val now = ServerBackups.fetch(client) ?: return
            if (now != backups) { backups = now; emit() }
        } catch (e: Exception) {
            deps.log("backups not read: ${e.message}")
        }
    }

    /** The pictures both ways; a failure is a note, never an offline server. */
    private fun picturesPass(port: ServerFilesPort, libraryId: String, client: PeerHttp, cancelled: () -> Boolean) {
        try {
            if (ServerArt(port.folder, port.artDir, deps.log).run(client, libraryId, cancelled, canMove = { !deps.metered() }).downloaded > 0) deps.picturesChanged()
        } catch (e: ServerRemoved) {
            throw e
        } catch (e: ServerSignedOut) {
            throw e
        } catch (e: Exception) {
            deps.log("pictures not synced: ${e.message}")
        }
    }

    private fun onStatus(status: ServerStatus) {
        val was = reachable
        reachable = status.state == ServerLinkState.Connected || status.state == ServerLinkState.Syncing
        sharedStore.setOnline(reachable)
        if (reachable && !was) serverJobs?.resume()
        if (status.state == ServerLinkState.Removed || status.state == ServerLinkState.SignedOut) deps.log("the server sign-in ended (${status.state}); the library stays on this phone")
        emit()
    }

    private fun jobsUp() {
        if (serverJobs != null || conn == null) return
        serverJobs = ServerJobs(File(deps.dir, "server-jobs.json"), client = { liveClient() }, serverName = "Your Keepfin Server", changed = { jobsFlow.value = serverJobs?.rows().orEmpty() }, log = deps.log, pollMs = deps.tuning.jobsPollMs)
        jobsFlow.value = serverJobs?.rows().orEmpty()
    }

    private fun emit(): ServerModeState {
        val c = conn
        val s = if (c == null) ServerModeState(downloadHere = downloadHere) else {
            val status = link?.current() ?: ServerStatus()
            ServerModeState(
                connection = photo.file().let { ServerConnectionInfo(c.urls, c.personName, c.libraryId, it?.absolutePath, it?.lastModified() ?: 0, backups) },
                status = status,
                notOnServer = files?.notOnServer().orEmpty().map { NotOnServerItem(it.itemId, it.message) },
                needsCombine = deps.current()?.libraryId != c.libraryId,
                downloadHere = downloadHere,
                canStream = reachable,
                waitingUpload = files?.waitingUpload().orEmpty(),
                coming = files?.coming().orEmpty(),
                paused = paused,
            )
        }
        flow.value = s
        return s
    }

    private fun readSetting(name: String): Boolean = try { JSONObject(settingsFile.readText(Charsets.UTF_8)).optBoolean(name) } catch (e: Exception) { false }

    private fun writeSettings() {
        settingsFile.parentFile?.mkdirs()
        writeLocalAtomic(settingsFile, JSONObject().put("downloadHere", downloadHere).put("paused", paused).toString().toByteArray(Charsets.UTF_8))
    }
}
