package app.keepfin.server

import app.keepfin.net.PeerHttpError
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** One request as the tiny test server read it. */
private class Seen(val method: String, val target: String, val headers: Map<String, String>, val body: String)

/** A tiny HTTP/1.1 server on loopback: one exchange per connection, answers as the test routes say. */
private class MiniServer {
    private val socket = ServerSocket(0, 20, InetAddress.getLoopbackAddress())
    val seen = java.util.concurrent.CopyOnWriteArrayList<Seen>()
    private val routes = LinkedHashMap<String, (Seen) -> Triple<Int, String, Map<String, String>>>()
    val base get() = "http://127.0.0.1:${socket.localPort}"

    fun route(prefix: String, handler: (Seen) -> Triple<Int, String, Map<String, String>>) { routes[prefix] = handler }

    fun start() {
        Thread {
            while (!socket.isClosed) {
                val s = try { socket.accept() } catch (e: Exception) { return@Thread }
                Thread { try { serve(s) } catch (e: Exception) { /* a test closed it */ } }.also { it.isDaemon = true }.start()
            }
        }.also { it.isDaemon = true }.start()
    }

    fun stop() = socket.close()

    private fun serve(s: Socket) = s.use {
        val input = s.getInputStream().buffered()
        fun line(): String { val b = ByteArrayOutputStream(); while (true) { val c = input.read(); if (c < 0 || c == '\n'.code) break; if (c != '\r'.code) b.write(c) }; return b.toString(Charsets.UTF_8) }
        val first = line().split(' ')
        val headers = LinkedHashMap<String, String>()
        while (true) { val h = line(); if (h.isEmpty()) break; headers[h.substringBefore(':').lowercase()] = h.substringAfter(':').trim() }
        val body = ByteArray(headers["content-length"]?.toInt() ?: 0).also { var n = 0; while (n < it.size) { val r = input.read(it, n, it.size - n); if (r < 0) break; n += r } }
        val request = Seen(first[0], first[1], headers, String(body, Charsets.UTF_8))
        seen += request
        val (status, text, extra) = routes.entries.firstOrNull { request.target.startsWith(it.key) }?.value?.invoke(request) ?: Triple(404, "{}", emptyMap())
        val bytes = text.toByteArray()
        val out = s.getOutputStream()
        out.write(("HTTP/1.1 $status X\r\ncontent-type: application/json\r\ncontent-length: ${bytes.size}\r\nconnection: close\r\n" + extra.entries.joinToString("") { "${it.key}: ${it.value}\r\n" } + "\r\n").toByteArray())
        if (request.method != "HEAD") out.write(bytes)
        out.flush()
    }
}

class ServerClientTest {
    private val server = MiniServer()

    private fun ok(body: String = "{}", status: Int = 200) = Triple(status, body, emptyMap<String, String>())

    @After fun stop() = server.stop()

    @Test fun `device protocol paths become the server's sync routes`() {
        assertEquals("/api/v1/sync/hello", serverPath("/v1/hello"))
        assertEquals("/api/v1/sync/libraries/x/segments?vector=a%3D1", serverPath("/v1/libraries/x/segments?vector=a%3D1"))
        assertEquals("/api/v1/devices", serverPath("/api/v1/devices"))
    }

    @Test fun `an address is made into an http base without a trailing slash`() {
        assertEquals("http://192.168.1.20:8080", normalizeServerUrl("192.168.1.20:8080"))
        assertEquals("https://keep.example.com", normalizeServerUrl(" https://keep.example.com/ "))
        assertEquals("http://host/keepfin", normalizeServerUrl("http://host/keepfin/"))
        assertNull(normalizeServerUrl(""))
        assertNull(normalizeServerUrl("ftp://host"))
    }

    @Test fun `requests carry the bearer token and use the mapped path`() {
        server.route("/api/v1/sync/hello") { ok("""{"serverId":"s1"}""") }
        server.start()
        val answer = ServerClient(server.base, "tok-123").json("GET", "/v1/hello")
        assertEquals("s1", answer.getString("serverId"))
        val s = server.seen.single()
        assertEquals("/api/v1/sync/hello", s.target)
        assertEquals("Bearer tok-123", s.headers["authorization"])
    }

    @Test fun `a path prefix of the address is kept`() {
        server.route("/keepfin/api/v1/sync/hello") { ok() }
        server.start()
        ServerClient("${server.base}/keepfin", "t").json("GET", "/v1/hello")
        assertEquals("/keepfin/api/v1/sync/hello", server.seen.single().target)
    }

    @Test fun `a query string and a range header go through`() {
        server.route("/api/v1/sync/revisions") { ok("abc") }
        server.start()
        ServerClient(server.base, "t").request("GET", "/v1/revisions/ff?path=a%20b", headers = mapOf("range" to "bytes=5-")).use { assertEquals(200, it.code) }
        assertEquals("/api/v1/sync/revisions/ff?path=a%20b", server.seen.single().target)
        assertEquals("bytes=5-", server.seen.single().headers["range"])
    }

    @Test fun `a pull with a long vector is a POST with the vector in the body`() {
        val vector = (1..1000).associate { "%08x-0000-4000-8000-%012d".format(it, it) to it.toLong() }
        val text = app.keepfin.net.SegmentFiles.formatVector(vector)
        server.route("/api/v1/sync/libraries/lib1/segments/pull") { ok("frames", 200).let { Triple(200, "frames", mapOf("x-keepfin-vector" to "a=1")) } }
        server.start()
        ServerClient(server.base, "t").request("GET", "/v1/libraries/lib1/segments?vector=${java.net.URLEncoder.encode(text, "UTF-8")}").use {
            assertEquals(200, it.code)
            assertEquals("a=1", it.header("x-keepfin-vector"))
        }
        val s = server.seen.single()
        assertEquals("POST", s.method)
        assertEquals("/api/v1/sync/libraries/lib1/segments/pull", s.target)
        assertEquals(text, JSONObject(s.body).getString("vector"))
        assertEquals("Bearer t", s.headers["authorization"])
        assertTrue(text.length > 30_000)
    }

    @Test fun `an older server without the pull route is asked with the GET and remembered`() {
        server.route("/api/v1/sync/libraries/lib1/segments?vector=a%3D1") { ok("old") }
        server.start()
        val client = ServerClient(server.base, "t")
        repeat(2) { client.request("GET", "/v1/libraries/lib1/segments?vector=a%3D1").use { assertEquals(200, it.code) } }
        assertEquals(listOf("POST", "GET", "GET"), server.seen.map { it.method })
    }

    @Test fun `other requests are not turned into a pull`() {
        assertNull(ServerClient.pullAsPost("GET", "/v1/libraries/lib1/segments"))
        assertNull(ServerClient.pullAsPost("POST", "/v1/libraries/lib1/segments?vector=a"))
        assertNull(ServerClient.pullAsPost("GET", "/v1/libraries/lib1/x/segments?vector=a"))
        assertEquals("/v1/libraries/lib1/segments/pull" to "a=1", ServerClient.pullAsPost("GET", "/v1/libraries/lib1/segments?vector=a%3D1"))
    }
    @Test fun `401 means signed out and 410 means removed`() {
        server.route("/api/v1/sync/hello") { ok("""{"error":"signed-out"}""", 401) }
        server.route("/api/v1/sync/libraries") { ok("""{"reason":"removed"}""", 410) }
        server.start()
        val client = ServerClient(server.base, "t")
        assertThrows(ServerSignedOut::class.java) { client.json("GET", "/v1/hello") }
        assertThrows(ServerRemoved::class.java) { client.json("GET", "/v1/libraries/x") }
    }

    @Test fun `other failures carry the server's words`() {
        server.route("/api/v1/sync/jobs") { ok("""{"error":"storage","message":"This file does not fit."}""", 507) }
        server.start()
        val e = assertThrows(PeerHttpError::class.java) { ServerClient(server.base, "t").json("POST", "/v1/jobs", JSONObject().put("a", 1)) }
        assertEquals(507, e.status)
        assertEquals("storage", e.code)
        assertEquals("This file does not fit.", e.message)
        assertEquals("""{"a":1}""", server.seen.single().body)
    }

    @Test fun `redirects are never followed so the token stays here`() {
        server.route("/api/v1/sync/hello") { Triple(302, "{}", mapOf("location" to "http://example.invalid/")) }
        server.start()
        ServerClient(server.base, "t").request("GET", "/v1/hello").use { assertEquals(302, it.code) }
    }

    @Test fun `enrolling sends the sign-in once and returns the token`() {
        server.route("/api/v1/devices") { ok("""{"deviceId":"d1","token":"secret","personId":"p1","libraryId":"l1","serverId":"s1"}""", 201) }
        server.start()
        val e = enrollDevice(server.base, "Pixel", "android", "Sama", "pw")
        assertEquals("secret", e.token)
        assertEquals("l1", e.libraryId)
        val s = server.seen.single()
        val body = JSONObject(s.body)
        assertEquals("Sama", body.getString("person"))
        assertEquals("android", body.getString("platform"))
        assertNull(s.headers["authorization"])
    }

    @Test fun `a wrong password is said in words`() {
        server.route("/api/v1/devices") { ok("""{"error":"nope"}""", 401) }
        server.start()
        val e = assertThrows(PeerHttpError::class.java) { enrollDevice(server.base, "Pixel", "android", "Sama", "bad") }
        assertEquals("The name or password is not right.", e.message)
    }

    @Test fun `an address that is not a server is said in words`() {
        server.route("/api/v1/devices") { ok("<html>hello</html>") }
        server.start()
        val e = assertThrows(PeerHttpError::class.java) { enrollDevice(server.base, "Pixel", "android", "Sama", "pw") }
        assertTrue(e.message!!.contains("did not answer like a Keepfin Server"))
    }
}
