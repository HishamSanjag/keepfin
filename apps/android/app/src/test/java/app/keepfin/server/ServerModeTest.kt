package app.keepfin.server

import app.keepfin.cloud.SoftwareBox
import app.keepfin.merge.CombinePreview
import app.keepfin.net.FakeNetLibrary
import app.keepfin.net.NetLibrary
import app.keepfin.net.PeerHttp
import java.io.File
import java.io.InputStream
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicReference
import okhttp3.Response
import okhttp3.WebSocket
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerModeTest {
    private val dir: File = Files.createTempDirectory("keepfin-smode").toFile()
    private var enrolled = Enrolled("dev1", "TOKEN", "p1", "lib-server", "srv1")
    private val current = AtomicReference<CurrentLibrary?>(CurrentLibrary("lib-own", isEmpty = false))
    private val open = AtomicReference<NetLibrary?>(null)
    private val held = AtomicReference<String?>(null)
    private val combines = ArrayList<Boolean>()
    private val helloMode = AtomicReference("up")
    private var mode: ServerMode? = null
    private var separations = 0
    private val enrollFails = AtomicReference<Exception?>(null)

    private val jobsRefused = java.util.concurrent.atomic.AtomicBoolean()
    private val syncRefused = java.util.concurrent.atomic.AtomicBoolean()

    private val peer = object : PeerHttp {
        override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response = throw UnsupportedOperationException()
        override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject = when (helloMode.get()) {
            "up" -> JSONObject().put("serverId", "srv1")
            "removed" -> throw ServerRemoved()
            else -> throw java.io.IOException("down")
        }.also { if (path != "/v1/hello" && jobsRefused.get()) throw ServerSignedOut() }
        override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = object : WebSocket {
            override fun request() = okhttp3.Request.Builder().url("http://127.0.0.1/").build()
            override fun queueSize() = 0L
            override fun send(text: String) = true
            override fun send(bytes: okio.ByteString) = true
            override fun close(code: Int, reason: String?) = true
            override fun cancel() {}
        }
    }

    @After fun stop() { mode?.close() }

    private fun make(): ServerMode = ServerMode(
        ServerModeDeps(
            dir = dir, box = SoftwareBox(), deviceName = "Pixel",
            current = { current.get() }, netLibrary = { id -> open.get()?.takeIf { it.libraryId == id } }, filesPort = { null },
            holds = { held.get() },
            combinePreview = { CombinePreview("server", "Your Keepfin Server", "lib-server", "Mine", null) },
            combineStart = { keepMine -> combines += keepMine }, combineCancel = {},
            clientFor = { _, _ -> peer },
            enroll = { _, _, _, _, _ -> enrollFails.get()?.let { throw it }; enrolled },
            sync = { _, _, _ -> if (syncRefused.get()) throw ServerSignedOut(); app.keepfin.net.SyncReport(0, 0, 0) },
            separate = { _ -> separations++; null },
            tuning = ServerLinkTuning(helloTimeoutMs = 300, heartbeatMs = 60_000, backoffMinMs = 20, backoffMaxMs = 100, libraryWaitMs = 20, jobsPollMs = 20),
        ),
    ).also { mode = it }

    private fun await(what: String, timeoutMs: Long = 5_000, check: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!check()) {
            if (System.currentTimeMillis() > end) throw AssertionError("timed out waiting for $what")
            Thread.sleep(10)
        }
    }

    @Test fun `with no Keepfin folder nothing is enrolled`() {
        current.set(null)
        val m = make()
        val e = assertThrows(ServerAccountError::class.java) { m.connect("http://host.local:8080", "Sama", "pw") }
        assertTrue(e.message!!.contains("Keepfin folder"))
        assertNull(m.state.value.connection)
        assertFalse(File(dir, "server.json").exists())
    }

    @Test fun `a phone whose library already is the server's syncs at once`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        val r = m.connect("http://host.local:8080", "Sama", "pw")
        assertFalse(r.needsCombine)
        assertFalse(r.joining)
        await("connected") { m.state.value.status.state == ServerLinkState.Connected || m.state.value.status.state == ServerLinkState.Syncing }
        assertEquals("Sama", m.state.value.connection!!.personName)
        assertFalse(m.state.value.needsCombine)
    }

    @Test fun `a phone with its own library is asked to combine, and nothing is synced into it`() {
        open.set(FakeNetLibrary(libraryId = "lib-own"))
        val m = make()
        val r = m.connect("http://host.local:8080", "Sama", "pw")
        assertTrue(r.needsCombine)
        assertTrue(m.state.value.needsCombine)
        assertTrue(combines.isEmpty())
        Thread.sleep(150)
        assertEquals(ServerLinkState.Idle, m.state.value.status.state) // the library is not the server's, so the link only waits
    }

    @Test fun `a library that is one person's is never offered to combine into another person's`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        m.disconnect()

        enrolled = Enrolled("dev2", "TOKEN2", "p2", "lib-ola", "srv1")
        val e = assertThrows(ServerAccountError::class.java) { m.connect("http://host.local:8080", "Ola", "pw") }
        assertTrue(e.message!!.contains("Sama's on this server"))
        assertNull(m.state.value.connection)
        assertTrue(combines.isEmpty())
        // Sama herself still gets back in
        enrolled = Enrolled("dev3", "TOKEN3", "p1", "lib-server", "srv1")
        assertFalse(m.connect("http://host.local:8080", "Sama", "pw").needsCombine)
    }

    @Test fun `an empty phone library just joins without a review`() {
        current.set(CurrentLibrary("lib-own", isEmpty = true))
        val m = make()
        val r = m.connect("http://host.local:8080", "Sama", "pw")
        assertTrue(r.joining)
        assertEquals(listOf(false), combines) // the server's library, not this phone's name and places
    }

    @Test fun `a library this phone already holds under another name is not connected twice`() {
        held.set("Family")
        val m = make()
        val e = assertThrows(ServerAccountError::class.java) { m.connect("http://host.local:8080", "Sama", "pw") }
        assertTrue(e.message!!.contains("\"Family\""))
        assertNull(m.state.value.connection)
        assertNull(File(dir, "server.json").takeIf { it.exists() })
    }

    @Test fun `a second connection is refused until the first is disconnected`() {
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        assertThrows(ServerAccountError::class.java) { m.connect("http://other.local:8080", "Sama", "pw") }
    }

    @Test fun `disconnecting forgets the server and touches nothing of the library`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        await("up") { m.state.value.status.state == ServerLinkState.Connected }
        m.disconnect()
        assertNull(m.state.value.connection)
        assertFalse(File(dir, "server.json").exists())
        assertNotNull(open.get()) // the library is still open and still the phone's own
    }

    @Test fun `a removed device is told so and keeps its library`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        helloMode.set("removed")
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        await("removed") { m.state.value.status.state == ServerLinkState.Removed }
        assertNotNull(m.state.value.connection) // the screens offer "Stop using the server"
        assertNotNull(open.get())
    }

    @Test fun `a saved sign-in resumes after a restart`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        make().also { it.connect("http://host.local:8080", "Sama", "pw") }.close()
        val again = ServerMode(
            ServerModeDeps(
                dir = dir, box = SoftwareBox(), deviceName = "Pixel", current = { current.get() }, netLibrary = { id -> open.get()?.takeIf { it.libraryId == id } }, filesPort = { null }, holds = { null },
                combinePreview = { error("no") }, combineStart = {}, combineCancel = {}, clientFor = { _, _ -> peer }, tuning = ServerLinkTuning(helloTimeoutMs = 300, backoffMinMs = 20, libraryWaitMs = 20),
            ),
        ).also { mode = it }
        // another Keystore key: the saved token cannot be read, so the sign-in is not used (the person signs in again)
        again.start()
        assertNotNull(again.state.value.connection)
        assertEquals(ServerLinkState.Idle, again.state.value.status.state)
    }

    @Test fun `keep choices and the download setting are kept`() {
        val m = make()
        assertFalse(m.state.value.downloadHere)
        m.setKeepRules(KeepRules(items = setOf("item-1", "item-2")))
        m.setKeepRules(KeepRules(items = setOf("item-2")))
        assertEquals(setOf("item-2"), m.keepRules().items)
        assertEquals(setOf("item-2"), make().keepRules().items)
        m.setDownloadHere(true)
        assertTrue(m.state.value.downloadHere)
        val again = make().also { it.start() }
        assertTrue(again.state.value.downloadHere)
    }

    @Test fun `with the download setting on, downloads stay on this phone`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        await("up") { m.state.value.status.state == ServerLinkState.Connected }
        m.setDownloadHere(true)
        assertFalse(m.enqueueOnServer("https://example.com/a", JSONObject().put("type", "audio"), null, null))
        m.setDownloadHere(false)
        assertTrue(m.enqueueOnServer("https://example.com/a", JSONObject().put("type", "audio"), null, null))
        await("row") { m.jobs.value.size == 1 }
    }

    @Test fun `leaving before a combine leaves the phone's own library alone`() {
        open.set(FakeNetLibrary(libraryId = "lib-own"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        assertNull(m.leave())
        assertEquals(0, separations)
        assertNull(m.state.value.connection)
    }

    @Test fun `leaving with the server's library open makes it the phone's own`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        assertNull(m.leave())
        assertEquals(1, separations)
    }

    private fun signedOut(): ServerMode {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        syncRefused.set(true)
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        await("signed out") { m.state.value.status.state == ServerLinkState.SignedOut }
        syncRefused.set(false)
        return m
    }

    @Test fun `signing in again with a wrong password, server or person changes nothing`() {
        val m = signedOut()
        val saved = File(dir, "server.json").readText()
        enrollFails.set(app.keepfin.net.PeerHttpError(401, "password", "The name or password is not right."))
        assertThrows(app.keepfin.net.PeerHttpError::class.java) { m.connect("http://host.local:8080", "Sama", "bad") }
        enrollFails.set(null)
        enrolled = Enrolled("dev2", "T2", "p1", "lib-server", "srv-other")
        assertEquals("That is a different server.", assertThrows(ServerAccountError::class.java) { m.connect("http://host.local:8080", "Sama", "pw") }.message)
        enrolled = Enrolled("dev2", "T2", "p2", "lib-ola", "srv1")
        assertEquals(
            "Sign in as Sama. To use another person's library, leave the server first.",
            assertThrows(ServerAccountError::class.java) { m.connect("http://host.local:8080", "Ola", "pw") }.message,
        )
        assertEquals(saved, File(dir, "server.json").readText())
        assertNotNull(m.state.value.connection)
    }

    @Test fun `signing in again keeps the connection and starts the link again`() {
        val m = signedOut()
        m.setKeepRules(KeepRules(items = setOf("item-1")))
        enrolled = Enrolled("dev2", "T2", "p1", "lib-server", "srv1")
        val r = m.connect("http://other.local:8080", "Sama", "pw")
        assertFalse(r.needsCombine)
        await("connected again") { m.state.value.status.state == ServerLinkState.Connected }
        assertEquals(listOf("http://other.local:8080", "http://host.local:8080"), m.state.value.connection!!.urls)
        assertEquals("dev2", JSONObject(File(dir, "server.json").readText()).getString("deviceId"))
        assertEquals(setOf("item-1"), m.keepRules().items)
    }

    @Test fun `a sign-in the server refuses outside the link ends it as signed out`() {
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        await("up") { m.state.value.status.state == ServerLinkState.Connected }
        jobsRefused.set(true)
        assertNotNull(m.jobAction("11111111-1111-1111-1111-111111111111", "cancel"))
        await("signed out") { m.state.value.status.state == ServerLinkState.SignedOut }
        assertNull(m.liveClient())
    }

    @Test fun `offline, a download is left to this phone`() {
        helloMode.set("down")
        current.set(CurrentLibrary("lib-server", false))
        open.set(FakeNetLibrary(libraryId = "lib-server"))
        val m = make()
        m.connect("http://host.local:8080", "Sama", "pw")
        m.syncNow()
        await("offline") { m.state.value.status.state == ServerLinkState.Offline }
        assertFalse(m.enqueueOnServer("https://example.com/a", JSONObject().put("type", "audio"), null, null))
        assertFalse(m.state.value.canStream)
    }
}
