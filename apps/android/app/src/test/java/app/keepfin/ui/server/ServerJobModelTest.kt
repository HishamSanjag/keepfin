package app.keepfin.ui.server

import app.keepfin.JobStatus
import app.keepfin.MediaKind
import app.keepfin.net.OutgoingJob
import app.keepfin.net.RemoteJobView
import app.keepfin.net.OutgoingJobs
import app.keepfin.server.ServerJobExtra
import java.nio.file.Files
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerJobModelTest {
    private val full = JSONObject()
        .put("title", "A long documentary").put("label", "1080p · MP4").put("kind", "video").put("provider", "YouTube").put("uploader", "Nature Co")
        .put("duration", 3600.0).put("status", "downloading").put("phase", "Merging").put("percent", 42.5).put("speed", 2_000_000).put("eta", 90)
        .put("downloadedBytes", 21_000_000).put("totalBytes", 50_000_000).put("expectedSize", 52_000_000).put("createdAt", 1_000)

    private fun out(state: String, job: JSONObject? = full) = OutgoingJob("r1", "server", "Server", "https://example.com/a", JSONObject().put("type", "video"), null, null, 5, 6, state, percent = 42.5, job = job)

    @Test fun `a server view with its full job becomes the phone's normal job with the same fields`() {
        val job = ServerJobModel.toJob(out("downloading"), null, reachable = true, coming = null, itemHere = false, picture = "file:///p.jpg")
        assertEquals("server:r1", job.id)
        assertEquals("A long documentary", job.title)
        assertEquals("1080p · MP4", job.label)
        assertEquals(MediaKind.VIDEO, job.kind)
        assertEquals("YouTube", job.provider)
        assertEquals("Nature Co", job.uploader)
        assertEquals(3600.0, job.duration!!, 0.0)
        assertEquals(JobStatus.DOWNLOADING, job.status)
        assertEquals("Merging", job.phase)
        assertEquals(42.5f, job.percent, 0f)
        assertEquals(2_000_000L, job.speed)
        assertEquals(90L, job.eta)
        assertEquals(21_000_000L, job.downloadedBytes)
        assertEquals(50_000_000L, job.totalBytes)
        assertEquals(52_000_000L, job.expectedSize)
        assertEquals("file:///p.jpg", job.thumbnail)
        assertEquals(5L, job.createdAt)
        assertNull(job.file)
        assertEquals("Downloading · 42%", job.onServer!!.stage)
    }

    @Test fun `the stage decides the status and what the row says`() {
        val coming = ServerModeJob.of(out("completed"), coming = 60)
        assertEquals(JobStatus.DOWNLOADING, coming.status)
        assertEquals(60f, coming.percent, 0f)
        assertEquals("Coming to this phone", coming.phase)
        assertEquals("Coming to this phone · 60%", coming.onServer!!.stage)

        val waiting = ServerModeJob.of(out("downloading"), reachable = false)
        assertEquals(JobStatus.QUEUED, waiting.status)
        assertEquals("Waiting for your server", waiting.onServer!!.stage)
        assertTrue(waiting.onServer!!.canDownloadHere)

        val saved = ServerModeJob.of(out("completed"), extra = ServerJobExtra(itemId = "i1"), itemHere = true)
        assertEquals(JobStatus.COMPLETED, saved.status)
        assertTrue(saved.onServer!!.itemHere)
        assertEquals("i1", saved.onServer!!.itemId)
        assertEquals(50_000_000L, saved.fileSize)

        val elsewhere = ServerModeJob.of(out("completed"))
        assertFalse(elsewhere.onServer!!.itemHere)
        assertEquals("Finished on your server", elsewhere.onServer!!.stage)

        assertEquals(JobStatus.FAILED, ServerModeJob.of(out("failed", JSONObject().put("error", "Gone"))).status)
        assertEquals("Gone", ServerModeJob.of(out("failed", JSONObject().put("error", "Gone"))).error)
        assertEquals(JobStatus.CANCELLED, ServerModeJob.of(out("cancelled")).status)
        assertEquals(JobStatus.PAUSED, ServerModeJob.of(out("paused")).status)
        assertEquals(JobStatus.QUEUED, ServerModeJob.of(out("sending", null)).status)
    }

    @Test fun `a request the server refused is marked so the row offers Remove, not a Retry that cannot work`() {
        val refused = ServerJobModel.toJob(out("refused"), null, reachable = true, coming = null, itemHere = false)
        assertEquals(JobStatus.FAILED, refused.status)
        assertEquals(true, refused.onServer?.refused)
        assertEquals(false, ServerJobModel.toJob(out("failed"), null, reachable = true, coming = null, itemHere = false).onServer?.refused)
    }

    @Test fun `a job without the full record still reads from the older fields`() {
        val o = OutgoingJob("r2", "server", "Server", "https://example.com/b", JSONObject().put("type", "audio"), null, null, 1, 1, "queued", title = "Old title", label = "MP3")
        val job = ServerModeJob.of(o)
        assertEquals("Old title", job.title)
        assertEquals("MP3", job.label)
        assertEquals(MediaKind.AUDIO, job.kind)
    }

    @Test fun `ids go both ways and the full job is kept and saved with the request`() {
        assertEquals("r1", ServerJobModel.requestIdOf("server:r1"))
        assertNull(ServerJobModel.requestIdOf("local-1"))
        val file = Files.createTempFile("keepfin-outjobs", ".json").toFile()
        val store = OutgoingJobs.open(file)
        val made = store.create("server", "Server", "https://example.com/a", JSONObject().put("type", "video"), null, null)
        store.applyView(made.requestId, RemoteJobView("downloading", 10.0, job = full))
        val again = OutgoingJobs.open(file).get(made.requestId)!!
        assertEquals("A long documentary", again.job!!.getString("title"))
        file.delete()
    }

    private object ServerModeJob {
        fun of(o: OutgoingJob, extra: ServerJobExtra? = null, reachable: Boolean = true, coming: Int? = null, itemHere: Boolean = false) =
            ServerJobModel.toJob(o, extra, reachable, coming, itemHere)
    }
}
