package app.keepfin.ui.downloads

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.Job
import app.keepfin.JobStatus
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListStyle
import app.keepfin.ui.Format
import app.keepfin.ui.UiTags
import app.keepfin.ui.jobs.JobActions
import app.keepfin.ui.jobs.JobMenu
import app.keepfin.ui.jobs.JobRow
import app.keepfin.ui.jobs.JobTile
import app.keepfin.ui.jobs.QueueEntry
import app.keepfin.ui.theme.rowHeight
import app.keepfin.ui.theme.tabular

/** The finished downloads as tiles (three, two or one across) or as lines of words; a collection's files are listed one by one here. */
internal fun LazyListScope.finishedAs(style: ListStyle, size: ItemSize, history: List<QueueEntry>, actions: JobActions) {
    val jobs = history.flatMap { entry -> when (entry) { is QueueEntry.Single -> listOf(entry.job); is QueueEntry.Group -> entry.children.filter { !it.status.active } } }
    val across = when (size) { ItemSize.Small -> 3; ItemSize.Medium -> 2; ItemSize.Large -> 1 }
    if (style == ListStyle.Grid) items(jobs.chunked(across), key = { row -> "tiles-" + row.first().id }, contentType = { "tiles" }) { row ->
        Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
            row.forEach { job -> Box(Modifier.weight(1f)) { JobTile(job, actions) } }
            if (row.size < across) Spacer(Modifier.weight((across - row.size).toFloat()))
        }
    } else items(jobs, key = { "line-" + it.id }, contentType = { "line" }) { job ->
        // a line only opens a file: anything else keeps the full row's status, Retry and menu
        if (!job.opensFromLine) JobRow(job, actions, attention = true)
        else Row(
            Modifier.fillMaxWidth().heightIn(min = rowHeight(if (size == ItemSize.Large) 56.dp else 48.dp)).clickable(role = Role.Button) { actions.open(job) }.testTag(UiTags.job(job.id)).padding(start = 16.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(job.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            (job.fileSize ?: job.totalBytes)?.let { Text(Format.bytes(it), style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            JobMenu(job, actions)
        }
    }
}

private val Job.opensFromLine: Boolean
    get() = status == JobStatus.COMPLETED && saveError == null && !filesRemoved && existing == null && (onServer?.itemHere ?: true)
