package app.keepfin.server

import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.util.concurrent.CopyOnWriteArrayList
import okhttp3.Response
import okhttp3.WebSocket
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A server's job routes as the test scripts them. */
private class FakeJobs : PeerHttp {
    val posts = CopyOnWriteArrayList<JSONObject>()
    val byRequest = CopyOnWriteArrayList<String>()
    @Volatile var post: (JSONObject) -> JSONObject = { JSONObject().put("view", JSONObject().put("state", "queued").put("percent", 0.0)) }
    @Volatile var lookup: (String) -> JSONObject = { throw PeerHttpError(404, "unknown", "No such request.") }
    @Volatile var list: (List<String>) -> JSONObject = { ids -> JSONObject().put("requests", JSONObject().apply { ids.forEach { put(it, JSONObject().put("view", JSONObject().put("state", "downloading").put("percent", 50.0))) } }) }

    override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response = throw UnsupportedOperationException()
    override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket = throw UnsupportedOperationException()
    override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject = when {
        method == "POST" && path == "/v1/jobs" -> { posts += json!!; post(json) }
        path.startsWith("/v1/jobs/by-request/") -> path.removePrefix("/v1/jobs/by-request/").also { byRequest += it }.let(lookup)
        path.startsWith("/v1/jobs?ids=") -> list(path.removePrefix("/v1/jobs?ids=").split(','))
        else -> throw IllegalStateException(path)
    }
}

class ServerJobsTest {
    private val file = File(Files.createTempDirectory("keepfin-sjobs").toFile(), "server-jobs.json")
    private val fake = FakeJobs()
    private val made = ArrayList<ServerJobs>()

    @After fun stop() = made.forEach { it.close() }

    private fun jobs(up: Boolean = true, poll: Long = 20): ServerJobs = ServerJobs(file, client = { if (up) fake else null }, serverName = "Server", pollMs = poll).also { made += it }
    private val format = JSONObject().put("type", "audio")

    private fun await(what: String, timeoutMs: Long = 5_000, check: () -> Boolean) {
        val end = System.currentTimeMillis() + timeoutMs
        while (!check()) {
            if (System.currentTimeMillis() > end) throw AssertionError("timed out waiting for $what")
            Thread.sleep(10)
        }
    }

    @Test fun `a completed job's item is remembered as downloaded here and survives a restart`() {
        fake.list = { ids -> JSONObject().put("requests", JSONObject().apply { ids.forEach { put(it, JSONObject().put("view", JSONObject().put("state", "completed").put("percent", 100.0).put("itemId", "item-$it"))) } }) }
        val j = jobs()
        val id = j.send("https://example.com/a", format, null, null)
        await("completed") { j.rows().single().state == "completed" }
        assertEquals(setOf("item-$id"), j.downloadedItems())
        j.dismiss(id)
        j.close()
        val again = jobs(up = false)
        assertEquals(setOf("item-$id"), again.downloadedItems())
    }

    @Test fun `removed from the history on another device, a finished download goes now and a running one when it ends, even after a restart`() {
        val state = java.util.concurrent.atomic.AtomicReference("downloading")
        fake.list = { ids -> JSONObject().put("requests", JSONObject().apply { ids.forEach { put(it, JSONObject().put("view", JSONObject().put("state", state.get()).put("percent", 50.0))) } }) }
        val j = jobs()
        val running = j.send("https://example.com/a", format, null, null)
        await("downloading") { j.rows().single().state == "downloading" }
        j.forget(listOf(running))
        assertEquals("still running: the row stays", listOf(running), j.rows().map { it.requestId })
        j.close()
        // after a restart the server says it ended: the row goes
        state.set("completed")
        val again = jobs()
        await("gone after it ended") { again.rows().isEmpty() }
    }

    @Test fun `a job that is not complete or names no item records nothing`() {
        fake.list = { ids -> JSONObject().put("requests", JSONObject().apply { ids.forEach { put(it, JSONObject().put("view", JSONObject().put("state", "downloading").put("percent", 50.0).put("itemId", "early"))) } }) }
        val j = jobs()
        j.send("https://example.com/a", format, null, null)
        await("downloading") { j.rows().single().state == "downloading" }
        assertTrue(j.downloadedItems().isEmpty())
    }

    @Test fun `a request is written to disk with its id before it is sent`() {
        val j = jobs(up = false)
        val id = j.send("https://example.com/a", format, null, "space1")
        val saved = JSONObject(file.readText())
        assertEquals(id, saved.getJSONArray("jobs").getJSONObject(0).getString("requestId"))
        assertEquals("sending", saved.getJSONArray("jobs").getJSONObject(0).getString("state"))
        assertTrue(fake.posts.isEmpty())
    }

    @Test fun `a sent request is delivered once and shows the server's view`() {
        val j = jobs()
        val id = j.send("https://example.com/a", format, null, null)
        await("queued") { j.rows().single().state == "downloading" || j.rows().single().state == "queued" }
        assertEquals(1, fake.posts.size)
        assertEquals(id, fake.posts.single().getString("requestId"))
        await("polled") { j.rows().single().state == "downloading" }
        assertEquals(50.0, j.rows().single().percent, 0.0)
        assertEquals(1, fake.posts.size)
    }

    @Test fun `after a lost answer the server is asked about the id before anything is sent again`() {
        var first = true
        fake.post = { if (first) { first = false; throw IOException("connection reset") } else JSONObject().put("view", JSONObject().put("state", "queued").put("percent", 0.0)) }
        fake.lookup = { JSONObject().put("view", JSONObject().put("state", "downloading").put("percent", 10.0)) } // it had arrived
        val j = jobs()
        val id = j.send("https://example.com/a", format, null, null)
        await("first try") { fake.posts.size == 1 }
        j.resume()
        await("known") { j.rows().single().state == "downloading" }
        assertEquals(listOf(id), fake.byRequest.distinct())
        assertEquals(1, fake.posts.size) // never downloaded twice
    }

    @Test fun `when the server has no record of a timed-out request it is sent again with the same id`() {
        var first = true
        fake.post = { if (first) { first = false; throw IOException("timeout") } else JSONObject().put("view", JSONObject().put("state", "queued").put("percent", 0.0)) }
        val j = jobs()
        val id = j.send("https://example.com/a", format, null, null)
        await("first try") { fake.posts.size == 1 }
        j.resume()
        await("second try") { fake.posts.size == 2 }
        assertEquals(id, fake.posts[0].getString("requestId"))
        assertEquals(id, fake.posts[1].getString("requestId"))
    }

    @Test fun `what was not answered before the app stopped is sent after it restarts`() {
        val id = jobs(up = false).send("https://example.com/a", format, null, null)
        made.forEach { it.close() }
        val again = jobs()
        again.resume()
        await("delivered") { fake.posts.size == 1 }
        assertEquals(id, fake.posts.single().getString("requestId"))
    }

    @Test fun `a refusal is final but no room or a full queue stays and is tried again`() {
        fake.post = { throw PeerHttpError(403, "denied", "This device may not download.") }
        val a = jobs()
        a.send("https://example.com/a", format, null, null)
        await("refused") { a.rows().single().state == "refused" }
        assertEquals("This device may not download.", a.rows().single().error)

        made.forEach { it.close() }
        file.delete()
        fake.post = { throw PeerHttpError(507, "storage", "There is no room.") }
        val b = jobs()
        b.send("https://example.com/b", format, null, null)
        await("note") { b.rows().single().error == "There is no room." }
        assertEquals("sending", b.rows().single().state)
    }

    @Test fun `a download goes to the server only when it is reachable and the person did not ask for this phone`() {
        assertTrue(jobs().usable(downloadHere = false))
        assertTrue(!jobs().usable(downloadHere = true))
        assertTrue(!jobs(up = false).usable(downloadHere = false))
    }

    @Test fun `each entry of a collection is its own request and a playlist join is sent only when set`() {
        val j = jobs()
        val ids = j.sendAll(listOf(
            ServerDownload("https://example.com/1", format, null, null, joinPlaylist = "pl1"),
            ServerDownload("https://example.com/2", format, null, null, musicVideo = true),
        ))
        assertEquals(2, ids.toSet().size)
        await("both delivered") { fake.posts.size == 2 }
        val byUrl = fake.posts.associateBy { it.getString("url") }
        assertEquals("pl1", byUrl.getValue("https://example.com/1").getString("joinPlaylist"))
        assertFalse(byUrl.getValue("https://example.com/1").has("musicVideo"))
        assertTrue(byUrl.getValue("https://example.com/2").getBoolean("musicVideo"))
        assertFalse(byUrl.getValue("https://example.com/2").has("joinPlaylist"))
        assertEquals("pl1", JSONObject(file.readText()).getJSONArray("jobs").let { a -> (0 until a.length()).map { a.getJSONObject(it) }.first { it.getString("url").endsWith("/1") }.getString("joinPlaylist") })
    }

    @Test fun `the payload hash includes the playlist only when it is set`() {
        val f = JSONObject().put("type", "audio")
        val plain = app.keepfin.net.payloadHash("https://e.com/a", f, null, null)
        assertEquals(plain, app.keepfin.net.payloadHash("https://e.com/a", f, null, null, false, null))
        assertEquals(plain, app.keepfin.net.payloadHash("https://e.com/a", f, null, null, false, ""))
        assertTrue(plain != app.keepfin.net.payloadHash("https://e.com/a", f, null, null, false, "pl1"))
    }
}