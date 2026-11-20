package app.keepfin.server

import app.keepfin.folder.writeLocalAtomic
import app.keepfin.net.OutgoingJob
import app.keepfin.net.OutgoingJobs
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import app.keepfin.net.RemoteJobView
import app.keepfin.net.isTerminalJob
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

// Downloads this phone asks its Keepfin Server to make: the "Download on..." request of the device protocol, sent to the server. Each
// request is written to disk with its request id before it is sent and resent until the server answers; after a lost answer the server is
// asked about that id first, so one link is never downloaded twice. The server's view of each job is a row in the downloads.
// Port of packages/engine/server/serverJobs.ts over the phone's [OutgoingJobs].

const val SERVER_DEVICE_ID = "server"

/** One download for the server: a single link, or one entry of a collection (the server takes one link per request). */
class ServerDownload(val url: String, val format: JSONObject, val options: JSONObject? = null, val space: String? = null, val musicVideo: Boolean = false, val joinPlaylist: String? = null)

internal class ServerJobs(
    file: File,
    /** The server's connection when it is up now; null when there is none. */
    private val client: () -> PeerHttp?,
    private val serverName: String,
    private val changed: () -> Unit = {},
    private val log: (String) -> Unit = {},
    private val pollMs: Long = 2_000,
) {
    private val out = OutgoingJobs.open(file)
    private val unsure = HashSet<String>()
    private val inflight = HashSet<String>()
    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "keepfin-server-jobs").also { it.isDaemon = true } }
    private var armed: ScheduledFuture<*>? = null

    init {
        if (open().isNotEmpty()) arm()
    }

    /** True when a new download goes to the server: it is reachable and the person did not ask for this phone to download. */
    fun usable(downloadHere: Boolean): Boolean = !downloadHere && client() != null

    fun rows(): List<OutgoingJob> = out.list().take(100)

    /** Items the server made for this phone's requests, kept after the rows are dismissed: the keep rules rank them first ("downloaded here"). */
    fun downloadedItems(): Set<String> = synchronized(items) { items.toSet() }

    private val itemsFile = File(file.parentFile, "server-job-items.json")
    private val items: MutableSet<String> = LinkedHashSet<String>().apply {
        try { JSONArray(itemsFile.readText(Charsets.UTF_8)).let { a -> for (i in 0 until a.length()) add(a.getString(i)) } } catch (e: Exception) { /* none yet */ }
    }

    /** A completed job names the item it became. */
    private fun recordItem(view: JSONObject) {
        val id = view.optString("itemId")
        if (view.optString("state") != "completed" || id.isEmpty()) return
        synchronized(items) {
            if (!items.add(id)) return
            itemsFile.parentFile?.mkdirs()
            writeLocalAtomic(itemsFile, JSONArray(items.toList()).toString().toByteArray(Charsets.UTF_8))
        }
    }

    fun owns(requestId: String): Boolean = out.get(requestId) != null

    fun dismiss(requestId: String) {
        out.dismiss(requestId)
        changed()
    }

    /** Each download is written to disk with its own request id first, then sent: a lost answer never queues a link twice. */
    fun sendAll(downloads: List<ServerDownload>): List<String> = downloads.map { send(it.url, it.format, it.options, it.space, it.musicVideo, it.joinPlaylist) }

    /** Written to disk first, then sent. Returns the request id. */
    fun send(url: String, format: JSONObject, options: JSONObject?, space: String?, musicVideo: Boolean = false, joinPlaylist: String? = null): String {
        val job = out.create(SERVER_DEVICE_ID, serverName, url, format, options, space, musicVideo, joinPlaylist)
        log("a download was sent to the server")
        changed()
        arm()
        timer.execute { deliver(job.requestId) }
        return job.requestId
    }

    /** The server is reachable (again): what was not answered yet is sent or asked about. */
    fun resume() {
        timer.execute {
            // only what was never answered is sent; the rest is asked about by the poll (the server answers by request id)
            for (job in open().filter { it.state == "sending" }) deliver(job.requestId)
            arm()
        }
    }

    fun close() {
        armed?.cancel(false)
        armed = null
        timer.shutdown()
    }

    private fun open(): List<OutgoingJob> = out.openFor(SERVER_DEVICE_ID)

    @Synchronized private fun arm() {
        if (armed != null || timer.isShutdown) return
        armed = timer.scheduleWithFixedDelay({ try { poll() } catch (e: Exception) { /* asked again on the next tick */ } }, pollMs, pollMs, TimeUnit.MILLISECONDS)
    }

    /** What the server says about the open requests; the timer stops when none are left. */
    private fun poll() {
        val open = open()
        if (open.isEmpty()) {
            synchronized(this) { armed?.cancel(false); armed = null }
            return
        }
        val c = client() ?: return
        val ids = open.filter { it.state != "sending" }.map { it.requestId }
        if (ids.isNotEmpty()) {
            val answer = c.json("GET", "/v1/jobs?ids=${ids.joinToString(",")}", timeoutMs = 10_000).optJSONObject("requests") ?: JSONObject()
            for (id in ids) apply(id, answer.optJSONObject(id))
        }
        for (job in open.filter { it.state == "sending" }) deliver(job.requestId)
    }

    private fun apply(requestId: String, answer: JSONObject?) {
        val view = answer?.optJSONObject("view")
        val refused = answer?.optJSONObject("refused")
        when {
            view != null -> { out.applyView(requestId, RemoteJobView.of(view)); recordItem(view) }
            refused != null -> out.update(requestId) { it.state = "refused"; it.error = refused.optString("message") }
            answer == null -> deliver(requestId) // the server has no record of it: send it
        }
        changed()
    }

    private fun deliver(requestId: String) {
        val job = out.get(requestId) ?: return
        if (isTerminalJob(job.state)) return
        val c = client() ?: return
        synchronized(inflight) { if (!inflight.add(requestId)) return }
        try {
            if (requestId in unsure) {
                // a timed-out request may have arrived: ask before anything is sent again
                val known = try {
                    c.json("GET", "/v1/jobs/by-request/$requestId", timeoutMs = 10_000)
                } catch (e: PeerHttpError) {
                    if (e.status == 404) null else throw e
                }
                if (known != null) {
                    unsure.remove(requestId)
                    apply(requestId, known)
                    return
                }
            }
            val body = JSONObject().put("requestId", requestId).put("url", job.url).put("format", job.format)
            job.options?.let { body.put("options", it) }
            job.space?.let { body.put("space", it) }
            if (job.musicVideo) body.put("musicVideo", true)
            job.joinPlaylist?.let { body.put("joinPlaylist", it) }
            val answer = c.json("POST", "/v1/jobs", body, timeoutMs = 60_000)
            unsure.remove(requestId)
            val view = answer.optJSONObject("view")
            if (view != null) { out.applyView(requestId, RemoteJobView.of(view)); recordItem(view) } else out.update(requestId) { it.state = "queued" }
        } catch (e: PeerHttpError) {
            unsure.remove(requestId)
            when {
                e.status == 403 -> out.update(requestId) { it.state = "refused"; it.error = e.message }
                e.status == 507 || e.status == 429 -> out.update(requestId) { it.error = e.message } // stays: tried again
                e.status in 400..499 -> out.update(requestId) { it.state = "refused"; it.error = e.message }
            }
            log("the server did not take a download: ${e.message}")
        } catch (e: ServerSignedOut) {
            // the link says so; the request stays
        } catch (e: ServerRemoved) {
            // the same
        } catch (e: java.io.IOException) {
            unsure.add(requestId) // a lost connection: the same request is sent again, after asking
        } finally {
            synchronized(inflight) { inflight.remove(requestId) }
        }
        changed()
    }
}
