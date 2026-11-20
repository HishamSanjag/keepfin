package app.keepfin.server

import app.keepfin.cloud.SecretBox
import app.keepfin.folder.sql.KeepContext
import app.keepfin.folder.writeLocalAtomic
import app.keepfin.merge.CombinePreview
import app.keepfin.net.NetLibrary
import app.keepfin.net.OutgoingJob
import app.keepfin.net.PeerHttp
import app.keepfin.net.Sync
import app.keepfin.net.SyncReport
import java.io.File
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
    val clientFor: (url: String, token: String?) -> PeerHttp = { url, token -> ServerClient(url, token) },
    val enroll: ((String, String, String, String, String) -> Enrolled)? = null,
    val tuning: ServerLinkTuning = ServerLinkTuning(),
    /** The segment exchange (tests replace it). */
    val sync: (PeerHttp, NetLibrary, () -> Boolean) -> SyncReport = { c, l, cancelled -> Sync.library(c, l, cancelled) },
    val now: () -> Long = System::currentTimeMillis,
)

/** Tests make the link quick. */
internal class ServerLinkTuning(val helloTimeoutMs: Long = 5_000, val heartbeatMs: Long = 60_000, val backoffMinMs: Long = 2_000, val backoffMaxMs: Long = 30 * 60_000L, val libraryWaitMs: Long = 2_000, val jobsPollMs: Long = 2_000)

internal class ServerMode(private val deps: ServerModeDeps) : ServerModeApi {
    private val account = deps.enroll?.let { ServerAccount(deps.dir, deps.box, enroll = it) } ?: ServerAccount(deps.dir, deps.box)
    private val keepStore = KeepStore(File(deps.dir, "server-keep.json"))
    private val settingsFile = File(deps.dir, "server-settings.json")
    private val flow = MutableStateFlow(ServerModeState())
    private val jobsFlow = MutableStateFlow<List<OutgoingJob>>(emptyList())
    private var conn: ServerConnection? = null
    private var link: ServerLink? = null
    private var serverJobs: ServerJobs? = null
    private var files: ServerFiles? = null
    private var filesPortOf: ServerFilesPort? = null
    @Volatile private var reachable = false
    @Volatile private var token: String? = null
    private var downloadHere = readDownloadHere()
    private val sharedStore = ServerShared(File(deps.dir, "shared"), canMoveFiles = { !deps.metered() }, now = deps.now, log = deps.log)

    override val state: StateFlow<ServerModeState> get() = flow
    override val jobs: StateFlow<List<OutgoingJob>> get() = jobsFlow
    override val shared: StateFlow<SharedState> get() = sharedStore.state

    /** On app start: resumes a saved sign-in. */
    @Synchronized fun start() {
        conn = account.connection()
        token = account.token()
        if (conn != null && token == null) deps.log("the saved server sign-in could not be read")
        linkUp()
        jobsUp()
        emit()
    }

    @Synchronized override fun connect(url: String, person: String, password: String, deviceName: String?): ServerConnectResult {
        if (conn != null) throw ServerAccountError("This phone is already connected to a server. Disconnect it first.")
        if (url.isBlank() || person.isBlank() || password.isEmpty()) throw ServerAccountError("Enter the server address, your name and your password.")
        val name = deviceName?.trim()?.takeIf { it.isNotEmpty() }?.take(40) ?: deps.deviceName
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
        deps.log("disconnected from the server; the library stays on this phone")
        emit()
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
        keepStore.set(rules)
        link?.syncNow() // a new rule shows its effect at once
    }

    override fun setItemAlways(itemId: String, always: Boolean) {
        val rules = keepStore.get()
        setKeepRules(rules.copy(items = if (always) rules.items + itemId else rules.items - itemId))
    }

    override fun setDownloadHere(on: Boolean) {
        downloadHere = on
        writeLocalAtomic(settingsFile, JSONObject().put("downloadHere", on).toString().toByteArray(Charsets.UTF_8))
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
        return deps.clientFor(link?.current()?.address ?: c.urls.first(), t)
    }

    internal fun connection(): ServerConnection? = conn
    internal fun isReachable(): Boolean = reachable
    internal fun lastSeen(): Long? = link?.current()?.lastSyncAt
    internal fun syncPass(): ServerLink? = link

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

    private fun filesPass(libraryId: String, client: PeerHttp, cancelled: () -> Boolean): Int? {
        val port = deps.filesPort(libraryId) ?: return null
        val f = synchronized(this) {
            if (files == null || filesPortOf !== port) {
                filesPortOf = port
                files = ServerFiles(port, keep = { keepStore.get() }, partsDir = File(deps.dir, "server-parts"), canMoveFiles = { !deps.metered() }, now = deps.now, log = deps.log, downloadedOnServer = { serverJobs?.downloadedItems().orEmpty() })
            }
            files!!
        }
        val outcome = f.run(client, cancelled)
        if (outcome.downloaded > 0 || outcome.evicted > 0) deps.log("files: ${outcome.downloaded} came, ${outcome.uploaded} went, ${outcome.evicted} removed")
        emit()
        return outcome.pending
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
                connection = ServerConnectionInfo(c.urls, c.personName, c.libraryId),
                status = status,
                notOnServer = files?.notOnServer().orEmpty().map { NotOnServerItem(it.itemId, it.message) },
                needsCombine = deps.current()?.libraryId != c.libraryId,
                downloadHere = downloadHere,
                canStream = reachable,
                waitingUpload = files?.waitingUpload().orEmpty(),
            )
        }
        flow.value = s
        return s
    }

    private fun readDownloadHere(): Boolean = try { JSONObject(settingsFile.readText(Charsets.UTF_8)).optBoolean("downloadHere") } catch (e: Exception) { false }
}
