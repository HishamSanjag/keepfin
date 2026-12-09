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

/** What the server's view of a job says beyond the common fields: the item it became (for Open and Show in library), its picture and when it finished. */
data class ServerJobExtra(val itemId: String? = null, val picture: String? = null, val finishedAt: Long? = null, val kind: String? = null, val provider: String? = null)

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

    /** True when a new download goes to the server: it is reachable and the person did not ask for this phone to download. */
    fun usable(downloadHere: Boolean): Boolean = !downloadHere && client() != null

    /** Copies, so the list the screen watches changes whenever a job's own fields do. */
    fun rows(): List<OutgoingJob> = out.list().take(100).map { OutgoingJob.of(it.json()) }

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

    private val extrasFile = File(file.parentFile, "server-job-extras.json")
    private val extras = HashMap<String, ServerJobExtra>().apply {
        try {
            val o = JSONObject(extrasFile.readText(Charsets.UTF_8))
            for (k in o.keys()) o.getJSONObject(k).let { e ->
                put(k, ServerJobExtra(e.optString("itemId").ifEmpty { null }, e.optString("picture").ifEmpty { null }, if (e.has("finishedAt")) e.optLong("finishedAt") else null, e.optString("kind").ifEmpty { null }, e.optString("provider").ifEmpty { null }))
            }
        } catch (e: Exception) { /* none yet */ }
    }

    fun extra(requestId: String): ServerJobExtra? = synchronized(extras) { extras[requestId] }

    private fun noteExtra(requestId: String, view: JSONObject) {
        fun s(k: String) = view.optString(k, "").takeIf { it.isNotEmpty() && it != "false" }
        val e = ServerJobExtra(s("itemId"), s("picture"), if (view.has("finishedAt") && !view.isNull("finishedAt")) view.optLong("finishedAt") else null, s("kind"), s("provider"))
        synchronized(extras) {
            if (extras[requestId] == e) return
            extras[requestId] = e
            val o = JSONObject()
            for ((k, v) in extras) o.put(k, JSONObject().apply {
                v.itemId?.let { put("itemId", it) }; v.picture?.let { put("picture", it) }; v.finishedAt?.let { put("finishedAt", it) }; v.kind?.let { put("kind", it) }; v.provider?.let { put("provider", it) }
            })
            extrasFile.parentFile?.mkdirs()
            writeLocalAtomic(extrasFile, o.toString().toByteArray(Charsets.UTF_8))
        }
    }

    /** Pause, resume, cancel or retry a download running on the server; the answer is its new view. Throws when the server cannot be reached. */
    fun act(requestId: String, verb: String) {
        require(verb in setOf("pause", "resume", "cancel", "retry"))
        val c = client() ?: throw java.io.IOException("The server cannot be reached right now.")
        val answer = c.json("POST", "/v1/jobs/$requestId/$verb", JSONObject(), timeoutMs = 30_000)
        // the server took the retry: the row is open again before its answer is read, and the poll runs again
        if (verb == "retry") { out.reopen(requestId); arm() }
        answer.optJSONObject("view")?.let { take(requestId, it) }
        changed()
    }

    private val picturesDir = File(file.parentFile, "server-pictures")

    /** The picture of a server job, cached on this phone; null when the server has none or cannot be asked now. Blocks. */
    fun picture(requestId: String): File? {
        if (!isRequestId(requestId)) return null // the id names a cache file and an address: only a request id is asked for
        val cached = File(picturesDir, requestId)
        if (cached.isFile && cached.length() > 0) return cached
        val c = client() ?: return null
        return try {
            c.request("GET", "/v1/jobs/$requestId/picture", timeoutMs = 20_000).use { r ->
                if (r.code != 200) return null
                val bytes = r.body?.bytes() ?: return null
                if (bytes.isEmpty() || bytes.size > 8_000_000) return null
                picturesDir.mkdirs()
                writeLocalAtomic(cached, bytes)
                cached
            }
        } catch (e: java.io.IOException) { null }
    }

    /** The request as it was made, to run it on this phone instead; null when it is not known. */
    fun request(requestId: String): OutgoingJob? = out.get(requestId)

    fun owns(requestId: String): Boolean = out.get(requestId) != null

    /** Removed from the history on another device while it still ran: kept on disk, so it leaves the list when it ends (the server keeps it removed). */
    private val goneFile = File(file.parentFile, "server-job-gone.json")
    private val gone: MutableSet<String> = LinkedHashSet<String>().apply {
        try { JSONArray(goneFile.readText(Charsets.UTF_8)).let { a -> for (i in 0 until a.length()) add(a.getString(i)) } } catch (e: Exception) { /* none yet */ }
    }

    // after a restart: the ones that ended meanwhile go now, then the open ones are asked about (every field above is set by now)
    init {
        forget(synchronized(gone) { gone.toList() })
        if (open().isNotEmpty()) arm()
    }

    /** Records another device removed from the history: a finished download leaves the list now, a running one when it ends. */
    fun forget(ids: List<String>) {
        if (ids.isEmpty()) return
        synchronized(gone) {
            for (id in ids) {
                val job = out.get(id)
                if (job == null || isTerminalJob(job.state)) { out.dismiss(id); gone -= id } else gone += id
            }
            goneFile.parentFile?.mkdirs()
            writeLocalAtomic(goneFile, JSONArray(gone.toList().takeLast(1000)).toString().toByteArray(Charsets.UTF_8))
        }
        changed()
    }

    /** The server's view of a job: its row, the item it became, its picture; one removed from the history while it ran goes once it ends. */
    private fun take(requestId: String, view: JSONObject) {
        out.applyView(requestId, RemoteJobView.of(view)); recordItem(view); noteExtra(requestId, view)
        if (isTerminalJob(view.optString("state")) && synchronized(gone) { requestId in gone }) forget(listOf(requestId))
    }

    /** The download now runs on this phone: the server row is marked stopped and goes at once, even while it was running (the server is told by the owed cancel). */
    fun moveAway(requestId: String) {
        out.update(requestId) { it.state = "cancelled" }
        dismiss(requestId)
    }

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
            view != null -> take(requestId, view)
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
            if (view != null) take(requestId, view) else out.update(requestId) { it.state = "queued" }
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

/** A request id is a UUID. */
internal fun isRequestId(id: String) = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", RegexOption.IGNORE_CASE).matches(id)
