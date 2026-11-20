package app.keepfin.ui.server

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.net.OutgoingJob
import app.keepfin.net.isTerminalJob
import kotlin.concurrent.thread

object ServerJobTags {
    const val SECTION = "server-jobs"
    fun row(id: String) = "server-job-$id"
    fun dismiss(id: String) = "server-job-dismiss-$id"
}

/** The downloads this phone sent to the server, as in "Download on…": "On the server · Downloading · 42%", the server's own words when it refused one. */
@Composable
fun ServerJobsHost() {
    val api = rememberServerApi() ?: return
    val jobs by api.jobs.collectAsStateWithLifecycle()
    ServerJobsSection(jobs, onDismiss = { id -> thread(isDaemon = true) { runCatching { api.dismissJob(id) } } })
}

@Composable
fun ServerJobsSection(jobs: List<OutgoingJob>, onDismiss: (String) -> Unit) {
    if (jobs.isEmpty()) return
    Column(Modifier.fillMaxWidth().testTag(ServerJobTags.SECTION)) {
        Text(
            "Sent to the server", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
        )
        for (job in jobs) ServerJobRow(job, onDismiss)
    }
}

@Composable
private fun ServerJobRow(job: OutgoingJob, onDismiss: (String) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).testTag(ServerJobTags.row(job.requestId))) {
        Text(job.title ?: job.url, fontSize = 15.sp, fontWeight = FontWeight.Medium, maxLines = 2)
        Text(
            "On the server · ${jobStateWords(job.state)}${if (job.state == "downloading") " · ${job.percent.toInt()}%" else ""}",
            fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        // a refusal carries the server's message
        job.error?.let { Text(it, fontSize = 13.sp, color = MaterialTheme.colorScheme.error) }
        if (job.state == "downloading") LinearProgressIndicator(progress = { (job.percent / 100.0).toFloat().coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
        if (isTerminalJob(job.state)) TextButton(onClick = { onDismiss(job.requestId) }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerJobTags.dismiss(job.requestId))) { Text("Dismiss") }
    }
}
