package app.keepfin.ui.server

import app.keepfin.ui.theme.caption
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.Job
import app.keepfin.LibraryItemKind
import app.keepfin.net.OutgoingJob
import app.keepfin.net.isTerminalJob
import app.keepfin.server.HistoryRow
import app.keepfin.server.ServerJobExtra
import app.keepfin.server.ServerModeApi
import app.keepfin.ui.Format
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.jobs.JobActions
import app.keepfin.ui.library.ArtTile
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

object ServerJobTags {
    fun history(id: String) = "history-row-$id"
    fun historyRan(id: String) = "history-ran-$id"
    fun historyRemove(id: String) = "history-remove-$id"
}

/** What a download on the server says now, and what can be done with it. [actions] are pause, resume, cancel, retry, here (download on this phone), open and show. */
class ServerStage(val line: String, val actions: List<String>, val progress: Float? = null)

object ServerStages {
    /**
     * The stages of one download that runs on the server: waiting its turn, running, then "Coming to this phone" with the percent while the
     * files step brings it down, then "Saved". With the server unreachable it says it waits, and offers to download here instead.
     * [coming] is the percent the file is coming (-1 unknown), null when it is not coming; [itemHere]: the item's file is on this phone.
     */
    fun of(job: OutgoingJob, extra: ServerJobExtra?, reachable: Boolean, coming: Int?, itemHere: Boolean): ServerStage {
        val state = job.state
        val unreachable = !reachable && !isTerminalJob(state)
        if (unreachable) return ServerStage("Waiting for your server", listOf("here"))
        return when (state) {
            "sending" -> ServerStage("Waiting for your server", listOf("here"))
            "refused" -> ServerStage("Refused", emptyList())
            "queued" -> ServerStage("Waiting its turn", listOf("pause", "cancel"))
            "preparing" -> ServerStage("Getting ready", listOf("cancel"))
            "downloading" -> ServerStage("Downloading · ${job.percent.toInt()}%", listOf("pause", "cancel"), (job.percent / 100.0).toFloat().coerceIn(0f, 1f))
            "processing" -> ServerStage("Finishing", listOf("cancel"))
            "paused" -> ServerStage("Paused", listOf("resume", "cancel"))
            "failed" -> ServerStage("Failed", listOf("retry"))
            "cancelled" -> ServerStage("Stopped", listOf("retry"))
            "completed" -> when {
                coming != null -> ServerStage("Coming to this phone" + (if (coming >= 0) " · $coming%" else ""), emptyList(), if (coming >= 0) coming / 100f else null)
                itemHere && extra?.itemId != null -> ServerStage("Saved", listOf("open", "show"))
                else -> ServerStage("Finished on your server", emptyList())
            }
            else -> ServerStage(state, emptyList())
        }
    }
}

/**
 * The downloads this phone sent to the server as the phone's own [Job]s: the list draws them with the same row as its other downloads.
 * Each picture is the server job's picture, fetched once and cached; "saved here" is read from the library.
 */
@Composable
fun rememberServerJobs(vm: StudioViewModel?): List<Job> {
    val api = rememberServerApi() ?: return emptyList()
    val outs by api.jobs.collectAsStateWithLifecycle()
    val state by api.state.collectAsStateWithLifecycle()
    val pictures = remember { mutableStateMapOf<String, String>() }
    val here = remember { mutableStateMapOf<String, Boolean>() }
    LaunchedEffect(outs, state.canStream, state.coming) {
        withContext(Dispatchers.IO) {
            for (o in outs) {
                val extra = api.jobExtra(o.requestId)
                if (extra?.picture != null && o.requestId !in pictures) api.jobPicture(o.requestId)?.let { pictures[o.requestId] = Uri.fromFile(it).toString() }
                val itemId = extra?.itemId
                if (itemId != null && o.state == "completed") here[o.requestId] = runCatching { vm?.lib?.browse?.item(itemId)?.remote == false }.getOrDefault(false)
            }
        }
    }
    return outs.map { o ->
        val extra = api.jobExtra(o.requestId)
        ServerJobModel.toJob(o, extra, state.canStream, extra?.itemId?.let { state.coming[it] }, here[o.requestId] == true, pictures[o.requestId])
    }
}

private fun run(label: String, work: () -> Unit) { thread(isDaemon = true, name = "keepfin-server-$label") { runCatching(work) } }

/** The row actions of the list, with the rows of the server's downloads (ids `server:<request>`) sent to the server and the others to the phone as before. */
fun JobActions.withServer(api: ServerModeApi, vm: StudioViewModel?): JobActions {
    val base = this
    fun server(id: String, then: (String) -> Unit, other: () -> Unit) { ServerJobModel.requestIdOf(id)?.let(then) ?: other() }
    fun act(id: String, verb: String) = server(id, { r -> run(verb) { api.jobAction(r, verb) } }) {
        when (verb) { "pause" -> base.pause(id); "resume" -> base.resume(id); "cancel" -> base.cancel(id); else -> base.retry(id) }
    }
    val remove: (String) -> Unit = { id -> server(id, { r -> run("dismiss") { api.dismissJob(r); api.removeHistory(r) } }) { base.remove(id) } }
    fun itemOf(job: Job, then: (app.keepfin.LibraryItem) -> Unit) {
        val itemId = job.onServer?.itemId ?: return
        run("item") { vm?.lib?.browse?.item(itemId)?.let { item -> Handler(Looper.getMainLooper()).post { then(item) } } }
    }
    val open: (Job) -> Unit = { job -> if (job.onServer != null) itemOf(job) { vm?.play(listOf(it), 0) } else base.open(job) }
    return JobActions(
        open = open, share = { if (it.onServer == null) base.share(it) }, saveCopy = { if (it.onServer == null) base.saveCopy(it) }, showSource = base.showSource,
        pause = { act(it, "pause") }, resume = { act(it, "resume") }, cancel = { act(it, "cancel") }, retry = { act(it, "retry") },
        retrySave = base.retrySave, remove = remove, delete = { if (it.onServer == null) base.delete(it) }, removeMember = { id -> server(id, { remove(id) }) { base.removeMember(id) } },
        playExisting = base.playExisting, downloadAnyway = base.downloadAnyway, spaceName = base.spaceName, inApp = base.inApp,
        openExternal = { job -> if (job.onServer != null) open(job) else base.openExternal(job) },
        downloadHere = { id -> ServerJobModel.requestIdOf(id)?.let { r -> run("here") { api.downloadHereInstead(r) } } },
        showInLibrary = { job -> if (job.onServer != null) itemOf(job) { vm?.showInLibrary(it.space) } else base.showInLibrary(job) },
    )
}

/** One row of the merged history of the Finished list: a download from the server or another device (this phone's own rows are the list's own). */
@Composable
fun HistoryRecordRow(row: HistoryRow, onRemove: () -> Unit, onOpen: (() -> Unit)? = null, vm: StudioViewModel? = null) {
    val r = row.record
    val kind = if (r.kind == "audio") LibraryItemKind.AUDIO else LibraryItemKind.VIDEO
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).testTag(ServerJobTags.history(r.id)), verticalAlignment = Alignment.Top) {
        ArtTile(rememberHistoryArt(r, vm), r.title ?: r.url, kind, Modifier.size(width = 88.dp, height = 50.dp))
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(r.title ?: r.url, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 2)
            Text(listOfNotNull(r.label, r.size?.takeIf { it > 0 }?.let { Format.bytes(it) }, historyState(r.state)).joinToString(" · "), style = MaterialTheme.typography.caption, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(row.ran, style = MaterialTheme.typography.caption, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag(ServerJobTags.historyRan(r.id)))
            r.error?.takeIf { r.state == "failed" }?.let { Text(it, style = MaterialTheme.typography.caption, color = MaterialTheme.colorScheme.error) }
            Row {
                onOpen?.let { TextButton(onClick = it, modifier = Modifier.heightIn(min = 48.dp)) { Text("Show in library") } }
                TextButton(onClick = onRemove, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerJobTags.historyRemove(r.id))) { Text("Remove") }
            }
        }
    }
}

fun historyState(state: String) = when (state) { "completed" -> "Saved"; "failed" -> "Failed"; else -> "Stopped" }

/** The merged history for the Finished view: rows of the server and other devices (this phone's own are the list's own rows), newest first. */
internal fun foreignHistory(rows: List<HistoryRow>, localIds: Set<String>): List<HistoryRow> = rows.filter { it.record.id !in localIds }

@Composable
fun rememberForeignHistory(localIds: Set<String>, localRecords: List<app.keepfin.server.HistoryRecord>): List<HistoryRow> {
    val api = rememberServerApi() ?: return emptyList()
    val h by api.history.collectAsStateWithLifecycle()
    return androidx.compose.runtime.remember(h, localIds, localRecords) {
        foreignHistory(app.keepfin.server.HistoryMerge.rows(localRecords, h.records, h.sent), localIds)
    }
}
