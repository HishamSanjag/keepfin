package app.keepfin.server

import app.keepfin.net.NetLibrary
import app.keepfin.net.PeerHttp
import app.keepfin.net.Sync
import app.keepfin.net.SyncReport
import app.keepfin.net.backoffDelay
import java.util.concurrent.Callable
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.WebSocket
import org.json.JSONObject

// The connection loop to a Keepfin Server: say hello (5 seconds) at the address that answers, sync the person's library, then wait for a
// change notice, a change of our own library, a change of network or the next minute. An unreachable server is retried with back-off
// (2 s up to 30 s). A removed device stops for good and deletes nothing. Android may end the process at any time: every step is
// resumable (segments by version vector, files by hash-checked parts). Port of packages/engine/server/serverLink.ts.

enum class ServerLinkState { Idle, Connected, Offline, Syncing, Removed, SignedOut }

data class ServerStatus(
    val state: ServerLinkState = ServerLinkState.Idle,
    val lastSyncAt: Long? = null,
    /** Files still to come or go (from the files step). */
    val pending: Int? = null,
    /** Plain words about the last problem, when there is one. */
    val note: String? = null,
    /** The address that answered last. */
    val address: String? = null,
)

class ServerLinkDeps(
    /** The addresses to try; the one that worked last first. */
    val urls: () -> List<String>,
    /** The server this device enrolled with: a hello from another one is not trusted. */
    val serverId: String,
    val clientFor: (url: String) -> PeerHttp,
    /** The person's library as the app has it open; null while none is (the loop waits). */
    val library: () -> NetLibrary?,
    /** After the segments are exchanged: the files. Its failure is a note, not an offline server. Returns the files still pending. */
    val afterPass: ((client: PeerHttp, cancelled: () -> Boolean) -> Int?)? = null,
    /** The segment exchange (tests replace it). */
    val sync: (PeerHttp, NetLibrary, () -> Boolean) -> SyncReport = { c, l, cancelled -> Sync.library(c, l, cancelled) },
    /** An address answered: it is tried first next time. */
    val answered: (url: String) -> Unit = {},
    val onStatus: (ServerStatus) -> Unit = {},
    /** False while the phone has no network at all: nothing is tried, the next network wakes the loop. */
    val networkUp: () -> Boolean = { true },
    val log: (String) -> Unit = {},
    val now: () -> Long = System::currentTimeMillis,
    val helloTimeoutMs: Long = 5_000,
    val heartbeatMs: Long = 60_000,
    val backoffMinMs: Long = 2_000,
    /** A server that comes back is found within this long (a hello is cheap), as on Windows. */
    val backoffMaxMs: Long = 30_000L,
    /** How long the loop waits for a library to be open. */
    val libraryWaitMs: Long = 2_000,
)

/** Says hello at each address at once; the first that answers as [serverId] wins. Null when none does within [timeoutMs]. */
internal fun pickAddress(urls: List<String>, serverId: String?, timeoutMs: Long, hello: (url: String) -> String?): String? {
    if (urls.isEmpty()) return null
    val pool = Executors.newFixedThreadPool(urls.size.coerceAtMost(4)) { r -> Thread(r, "keepfin-server-hello").also { it.isDaemon = true } }
    try {
        val done = ExecutorCompletionService<String?>(pool)
        for (url in urls) done.submit(Callable { try { url.takeIf { serverId == null || hello(url) == serverId } } catch (e: ServerSignedOut) { throw e } catch (e: ServerRemoved) { throw e } catch (e: Exception) { null } })
        val end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        repeat(urls.size) {
            val left = end - System.nanoTime()
            val f = done.poll(left.coerceAtLeast(0), TimeUnit.NANOSECONDS) ?: return null
            val won = try { f.get() } catch (e: java.util.concurrent.ExecutionException) { throw e.cause ?: e }
            if (won != null) return won
        }
        return null
    } finally {
        pool.shutdownNow()
    }
}

/** Change notices that start a pass: the library changed, or what is shared with this person did. */
private val WAKE_EVENTS = setOf("segments", "shared")

class ServerLink(private val deps: ServerLinkDeps) {
    @Volatile private var status = ServerStatus()
    @Volatile private var stopped = true
    private val lock = Object()
    private var kicked = false
    private var failures = 0
    private var thread: Thread? = null
    @Volatile private var socket: WebSocket? = null
    private val socketLock = Any()
    private var socketTurn = 0
    private var closedTurn = 0
    @Volatile private var current: Pair<String, PeerHttp>? = null
    private var offChange: (() -> Unit)? = null
    private var watched: NetLibrary? = null

    fun current(): ServerStatus = status

    @Synchronized fun start() {
        if (!stopped) return
        stopped = false
        failures = 0
        thread = Thread({ loop() }, "keepfin-server-link").also { it.isDaemon = true; it.start() }
    }

    fun stop() {
        val t: Thread?
        synchronized(this) {
            stopped = true
            t = thread
            thread = null
        }
        closeSocket()
        unwatch()
        synchronized(lock) { lock.notifyAll() }
        if (t != null && t !== Thread.currentThread()) t.join(3_000)
    }

    /** A request outside the loop was refused (401, or 410 when [removed]): the link ends as it would inside it. */
    fun refused(removed: Boolean) {
        if (stopped) return
        if (removed) end(ServerLinkState.Removed, "The server removed this device.") else end(ServerLinkState.SignedOut, "This device is not signed in to the server any more.")
        synchronized(lock) { lock.notifyAll() }
    }

    /** Makes the next pass happen now (also ends a back-off wait). */
    fun syncNow() {
        synchronized(lock) {
            kicked = true
            lock.notifyAll()
        }
    }

    /** The phone's network changed: the addresses are tried again from the start, and a pass runs at once. */
    fun networkChanged() {
        current = null
        failures = 0
        syncNow()
    }

    private fun set(state: ServerLinkState, note: String? = null, pending: Int? = status.pending, lastSyncAt: Long? = status.lastSyncAt) {
        // a pass that was still running when the sign-in ended does not bring the link back
        if (stopped && (status.state == ServerLinkState.SignedOut || status.state == ServerLinkState.Removed)) return
        status = ServerStatus(state, lastSyncAt, pending, note, current?.first ?: status.address)
        deps.onStatus(status)
    }

    private fun loop() {
        while (!stopped) {
            try {
                if (!deps.networkUp()) {
                    current = null
                    set(ServerLinkState.Offline, "The phone has no network.")
                    waitFor(deps.heartbeatMs)
                    continue
                }
                val lib = deps.library()
                if (lib == null) {
                    set(ServerLinkState.Idle)
                    waitFor(deps.libraryWaitMs)
                    continue
                }
                watch(lib)
                val client = connect()
                failures = 0
                openSocket(client)
                set(ServerLinkState.Syncing)
                val note = pass(client, lib)
                set(ServerLinkState.Connected, note, lastSyncAt = deps.now())
                waitFor(deps.heartbeatMs)
            } catch (e: ServerRemoved) {
                end(ServerLinkState.Removed, "The server removed this device.")
                return
            } catch (e: ServerSignedOut) {
                end(ServerLinkState.SignedOut, "This device is not signed in to the server any more.")
                return
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                if (stopped) return
                failures++
                current = null
                closeSocket()
                set(ServerLinkState.Offline, e.message ?: "The server could not be reached.")
                deps.log("server offline ($failures in a row)")
                waitFor(backoffDelay(failures - 1, deps.backoffMinMs, deps.backoffMaxMs))
            }
        }
    }

    private fun end(state: ServerLinkState, note: String) {
        stopped = true
        closeSocket()
        unwatch()
        set(state, note)
    }

    /** Hello at the address that worked, else at every address at once; the answer must come from the server this device joined. */
    private fun connect(): PeerHttp {
        current?.let { (url, client) ->
            if (helloAt(url, client) == deps.serverId) return client
            current = null
        }
        val won = pickAddress(deps.urls(), deps.serverId, deps.helloTimeoutMs) { url -> helloAt(url, deps.clientFor(url)) }
            ?: throw java.io.IOException("The server could not be reached.")
        deps.answered(won)
        val client = deps.clientFor(won)
        current = won to client
        return client
    }

    private fun helloAt(url: String, client: PeerHttp): String? = try {
        client.json("GET", "/v1/hello", timeoutMs = deps.helloTimeoutMs).optString("serverId").ifEmpty { null }
    } catch (e: ServerSignedOut) {
        throw e
    } catch (e: ServerRemoved) {
        throw e
    } catch (e: app.keepfin.net.PeerHttpError) {
        null
    }

    /** One pass: segments both ways, then the files. */
    private fun pass(client: PeerHttp, lib: NetLibrary): String? {
        synchronized(lock) { kicked = false }
        val report = deps.sync(client, lib) { stopped }
        if (report.denied != null) return "The server does not let this device sync the library."
        return try {
            deps.afterPass?.invoke(client, { stopped })?.let { set(status.state, status.note, pending = it) }
            null
        } catch (e: ServerRemoved) {
            throw e
        } catch (e: ServerSignedOut) {
            throw e
        } catch (e: Exception) {
            deps.log("files not synced: ${e.message}")
            "Some files could not be moved yet."
        }
    }

    private fun watch(lib: NetLibrary) {
        if (watched === lib) return
        unwatch()
        watched = lib
        offChange = lib.onChange { syncNow() }
    }

    private fun unwatch() {
        offChange?.invoke()
        offChange = null
        watched = null
    }

    private fun openSocket(client: PeerHttp) {
        if (socket != null) return
        val turn = synchronized(socketLock) { ++socketTurn }
        val made = client.events(
            { text -> if ((try { JSONObject(text).optString("t") } catch (e: Exception) { "" }) in WAKE_EVENTS) syncNow() },
            // a late close of an earlier socket leaves the live one alone
            { synchronized(socketLock) { if (socketTurn == turn) { closedTurn = turn; socket = null } } },
        )
        synchronized(socketLock) { if (closedTurn != turn) socket = made }
    }

    private fun closeSocket() {
        try { socket?.cancel() } catch (e: Exception) { /* already closed */ }
        socket = null
    }

    /** Sleeps until [ms] pass, a kick, or stop. Returns at once when a kick came during the pass. */
    private fun waitFor(ms: Long) {
        synchronized(lock) {
            val end = System.currentTimeMillis() + ms
            while (!kicked && !stopped) {
                val left = end - System.currentTimeMillis()
                if (left <= 0) break
                lock.wait(left)
            }
            kicked = false
        }
    }
}
