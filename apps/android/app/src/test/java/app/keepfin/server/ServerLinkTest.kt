package app.keepfin.server

import app.keepfin.net.FakeNetLibrary
import app.keepfin.net.NetLibrary
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import app.keepfin.net.SyncReport
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okio.ByteString
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A server that answers hello as the test says. */
private class FakeServer(val serverId: String = "srv1") {
    @Volatile var mode: String = "up" // up | down | signedOut | removed | other
    val hellos = AtomicInteger()

    fun peer() = object : PeerHttp {
        override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response = throw UnsupportedOperationException()
        override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject {
            hellos.incrementAndGet()
            return when (mode) {
                "up" -> JSONObject().put("serverId", serverId)
                "other" -> JSONObject().put("serverId", "someone-else")
                "signedOut" -> throw ServerSignedOut()
                "removed" -> throw ServerRemoved()
                else -> throw IOException("connection refused")
            }
        }
        override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = object : WebSocket {
            override fun request(): Request = Request.Builder().url("http://127.0.0.1/").build()
            override fun queueSize() = 0L
            override fun send(text: String) = true
            override fun send(bytes: ByteString) = true
            override fun close(code: Int, reason: String?) = true
            override fun cancel() {}
        }
    }
}

class ServerLinkTest {
    private val server = FakeServer()
    private val lib = FakeNetLibrary()
    private val statuses = java.util.concurrent.CopyOnWriteArrayList<ServerStatus>()
    private val passes = AtomicInteger()
    private var link: ServerLink? = null

    @After fun stop() { link?.stop() }

    private fun make(
        urls: List<String> = listOf("http://home:8080"),
        clientFor: (String) -> PeerHttp = { server.peer() },
        library: () -> NetLibrary? = { lib },
        networkUp: () -> Boolean = { true },
        afterPass: ((PeerHttp, () -> Boolean) -> Int?)? = null,
        sync: (PeerHttp, NetLibrary, () -> Boolean) -> SyncReport = { _, _, _ -> passes.incrementAndGet(); SyncReport(0, 0, 0) },
        answered: (String) -> Unit = {},
    ): ServerLink = ServerLink(
        ServerLinkDeps(
            urls = { urls }, serverId = "srv1", clientFor = clientFor, library = library, afterPass = afterPass, sync = sync, answered = answered,
            onStatus = { statuses += it }, networkUp = networkUp, helloTimeoutMs = 500, heartbeatMs = 60_000, backoffMinMs = 20, backoffMaxMs = 200, libraryWaitMs = 20, now = { 1234L },
        ),
    ).also { link = it }

    private fun await(what: String, timeoutMs: Long = 5_000, check: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!check()) {
            if (System.currentTimeMillis() > end) throw AssertionError("timed out waiting for $what; states: ${statuses.map { it.state }}")
            Thread.sleep(10)
        }
    }

    private fun reached(state: ServerLinkState) = statuses.any { it.state == state }

    @Test fun `a reachable server is synced and the link says connected`() {
        val l = make(afterPass = { _, _ -> 3 })
        l.start()
        await("connected") { l.current().state == ServerLinkState.Connected }
        assertTrue(reached(ServerLinkState.Syncing))
        assertEquals(1234L, l.current().lastSyncAt)
        assertEquals(3, l.current().pending)
        assertEquals("http://home:8080", l.current().address)
        assertEquals(1, passes.get())
    }

    @Test fun `an unreachable server is offline and is retried with back-off until it is back`() {
        server.mode = "down"
        val l = make()
        l.start()
        await("offline") { l.current().state == ServerLinkState.Offline }
        assertNotNull(l.current().note)
        await("several tries") { server.hellos.get() >= 3 }
        assertEquals(0, passes.get())
        server.mode = "up"
        await("connected again") { l.current().state == ServerLinkState.Connected }
        assertEquals(1, passes.get())
    }

    @Test fun `a hello from another server is not trusted`() {
        server.mode = "other"
        val l = make()
        l.start()
        await("offline") { l.current().state == ServerLinkState.Offline }
        assertEquals(0, passes.get())
    }

    @Test fun `401 ends the link as signed out and 410 as removed, and both stop for good`() {
        server.mode = "signedOut"
        val a = make()
        a.start()
        await("signed out") { a.current().state == ServerLinkState.SignedOut }
        val tries = server.hellos.get()
        Thread.sleep(150)
        assertEquals(tries, server.hellos.get())
        a.stop()

        server.mode = "removed"
        val b = make()
        b.start()
        await("removed") { b.current().state == ServerLinkState.Removed }
        assertEquals(0, passes.get())
    }

    @Test fun `no library open yet is idle, then it syncs when one opens`() {
        val open = java.util.concurrent.atomic.AtomicReference<NetLibrary?>(null)
        val l = make(library = { open.get() })
        l.start()
        await("idle") { reached(ServerLinkState.Idle) }
        open.set(lib)
        await("connected") { l.current().state == ServerLinkState.Connected }
    }

    @Test fun `no network tries nothing, and the next network wakes the link`() {
        val up = java.util.concurrent.atomic.AtomicBoolean(false)
        val l = make(networkUp = { up.get() })
        l.start()
        await("offline") { l.current().state == ServerLinkState.Offline }
        assertEquals(0, server.hellos.get())
        up.set(true)
        l.networkChanged()
        await("connected") { l.current().state == ServerLinkState.Connected }
    }

    @Test fun `the address that answers wins and is remembered`() {
        val answered = java.util.concurrent.CopyOnWriteArrayList<String>()
        val l = make(urls = listOf("http://dead:8080", "http://tailnet:8080"), clientFor = { url -> if (url.contains("dead")) FakeServer().also { it.mode = "down" }.peer() else server.peer() }, answered = { answered += it })
        l.start()
        await("connected") { l.current().state == ServerLinkState.Connected }
        assertEquals(listOf("http://tailnet:8080"), answered)
        assertEquals("http://tailnet:8080", l.current().address)
    }

    @Test fun `a change notice, the person's own change and Sync now each make a pass at once`() {
        val l = make()
        l.start()
        await("first pass") { passes.get() == 1 }
        lib.changed()
        await("pass after a library change") { passes.get() == 2 }
        l.syncNow()
        await("pass after sync now") { passes.get() == 3 }
    }

    @Test fun `files that could not be moved are a note, not an offline server`() {
        val l = make(afterPass = { _, _ -> throw IOException("disk") })
        l.start()
        await("connected") { l.current().state == ServerLinkState.Connected }
        assertEquals("Some files could not be moved yet.", l.current().note)
    }

    @Test fun `a server that will not sync this library is said in words`() {
        val l = make(sync = { _, _, _ -> SyncReport(0, 0, 0, "write") })
        l.start()
        await("connected") { l.current().state == ServerLinkState.Connected }
        assertEquals("The server does not let this device sync the library.", l.current().note)
    }

    @Test fun `a refused request that is not 401 or 410 is an offline server`() {
        val failing = object : PeerHttp {
            override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response = throw UnsupportedOperationException()
            override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject = throw PeerHttpError(503, "busy", "Busy.")
            override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = throw UnsupportedOperationException()
        }
        val l = make(clientFor = { failing })
        l.start()
        await("offline") { l.current().state == ServerLinkState.Offline }
        assertNull(l.current().lastSyncAt)
    }

    @Test fun `picking an address says hello everywhere and takes the first right answer`() {
        val order = pickAddress(listOf("a", "b", "c"), "srv1", 1_000) { url -> if (url == "b") "srv1" else if (url == "a") "wrong" else throw IOException("down") }
        assertEquals("b", order)
        assertNull(pickAddress(listOf("a"), "srv1", 200) { "wrong" })
        assertNull(pickAddress(emptyList(), "srv1", 200) { "srv1" })
    }
}
