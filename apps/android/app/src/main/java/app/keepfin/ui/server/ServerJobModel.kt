package app.keepfin.ui.server

import app.keepfin.Job
import app.keepfin.JobStatus
import app.keepfin.MediaKind
import app.keepfin.ServerRun
import app.keepfin.net.OutgoingJob
import app.keepfin.net.isTerminalJob
import app.keepfin.server.ServerJobExtra
import org.json.JSONObject

/** A download on the server as the phone's normal download: the same [Job] the queue rows draw, plus [ServerRun] for the stage. */
object ServerJobModel {
    const val PREFIX = "server:"

    fun idOf(requestId: String) = PREFIX + requestId

    /** The request id behind a row id, or null for a download of this phone. */
    fun requestIdOf(jobId: String): String? = if (jobId.startsWith(PREFIX)) jobId.removePrefix(PREFIX) else null

    /**
     * [coming] is the percent of the finished file that is coming to this phone (-1 unknown, null not coming); [itemHere] the item's file is on this
     * phone; [picture] the cached picture of the server's job as a uri.
     */
    fun toJob(out: OutgoingJob, extra: ServerJobExtra?, reachable: Boolean, coming: Int?, itemHere: Boolean, picture: String? = null): Job {
        val j: JSONObject = out.job ?: JSONObject()
        val stage = ServerStages.of(out, extra, reachable, coming, itemHere)
        val unreachable = !reachable && !isTerminalJob(out.state)
        val arriving = out.state == "completed" && coming != null && !unreachable
        val status = when {
            unreachable -> JobStatus.QUEUED
            arriving -> JobStatus.DOWNLOADING
            else -> when (out.state) {
                "sending", "queued" -> JobStatus.QUEUED
                "preparing" -> JobStatus.PREPARING
                "downloading" -> JobStatus.DOWNLOADING
                "processing" -> JobStatus.PROCESSING
                "paused" -> JobStatus.PAUSED
                "completed" -> JobStatus.COMPLETED
                "cancelled" -> JobStatus.CANCELLED
                else -> JobStatus.FAILED
            }
        }
        fun str(k: String) = j.optString(k, "").takeIf { it.isNotEmpty() }
        fun long(k: String) = if (j.has(k) && !j.isNull(k)) j.optLong(k) else null
        val percent = when {
            arriving -> coming!!.coerceIn(0, 100).toFloat()
            else -> (if (j.has("percent")) j.optDouble("percent") else out.percent).toFloat().coerceIn(0f, 100f)
        }
        val total = long("totalBytes") ?: out.totalBytes
        val running = !isTerminalJob(out.state)
        val kind = MediaKind.of(str("kind") ?: extra?.kind ?: out.format.optString("type"))
        return Job(
            id = idOf(out.requestId), url = out.url, title = str("title") ?: out.title ?: out.url, thumbnail = picture,
            uploader = str("uploader"), duration = if (j.has("duration") && !j.isNull("duration")) j.optDouble("duration") else null,
            provider = str("provider") ?: extra?.provider, label = str("label") ?: out.label ?: "", kind = kind, status = status, percent = percent,
            speed = if (arriving) null else long("speed") ?: out.speed, eta = if (arriving) null else long("eta") ?: out.eta,
            downloadedBytes = if (arriving) null else long("downloadedBytes"), totalBytes = if (arriving) null else total, expectedSize = if (arriving) null else long("expectedSize"),
            fileSize = if (out.state == "completed") total else null,
            phase = if (arriving) "Coming to this phone" else str("phase").takeIf { status != JobStatus.QUEUED },
            error = (str("error") ?: out.error).takeIf { status == JobStatus.FAILED || status == JobStatus.CANCELLED },
            file = null, publicUri = null, publicPath = null, saveError = null,
            createdAt = out.createdAt, completedAt = if (running) null else long("completedAt") ?: extra?.finishedAt ?: out.updatedAt, attempt = 1,
            onServer = ServerRun(stage.line, "here" in stage.actions, itemHere, extra?.itemId, refused = out.state == "refused"),
        )
    }
}
