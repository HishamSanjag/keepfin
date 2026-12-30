package app.keepfin.ui.server

import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import app.keepfin.server.HistoryRecord
import app.keepfin.server.HistoryRow
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.library.KindFilter
import app.keepfin.ui.library.LibrarySort
import app.keepfin.ui.library.StatusFilter
import app.keepfin.ui.library.artModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// History records of the person's other devices and server: they follow the same search, kind, state and sort as this phone's own rows.

/** A record without a kind (an older one) shows only while the kind filter is All, as on Windows. */
private fun HistoryRecord.matches(filter: KindFilter) = filter == KindFilter.ALL || kind == if (filter == KindFilter.AUDIO) "audio" else "video"

private fun HistoryRecord.shownTitle() = title ?: url

/** The rows that pass the filters of the history tools, in the chosen order (the same rules as [app.keepfin.ui.library.libraryItems]). */
internal fun filterForeignHistory(rows: List<HistoryRow>, query: String, kind: KindFilter, status: StatusFilter, sort: LibrarySort): List<HistoryRow> {
    val terms = query.trim().lowercase().split(' ', '\t', '\n').filter { it.isNotEmpty() }
    val kept = rows.filter { row ->
        val r = row.record
        r.matches(kind) &&
            (status == StatusFilter.ANY || r.state == status.name.lowercase()) &&
            terms.all { t -> listOfNotNull(r.title, r.url, r.ranOn, r.label).any { it.lowercase().contains(t) } }
    }
    return when (sort) {
        LibrarySort.NEWEST -> kept.sortedByDescending { it.record.finishedAt }
        LibrarySort.OLDEST -> kept.sortedBy { it.record.finishedAt }
        LibrarySort.TITLE -> kept.sortedBy { it.record.shownTitle().lowercase() }
        LibrarySort.LARGEST -> kept.sortedByDescending { it.record.size ?: 0L }
        LibrarySort.TITLE_REVERSED -> kept.sortedByDescending { it.record.shownTitle().lowercase() }
        LibrarySort.SMALLEST -> kept.sortedBy { it.record.size ?: 0L }
    }
}

/** True when [row] sorts before an entry of the list that has the given finish time, title and size, so the two lists merge in one order. */
internal fun precedes(row: HistoryRow, sort: LibrarySort, finishedAt: Long, title: String, size: Long): Boolean = when (sort) {
    LibrarySort.NEWEST -> row.record.finishedAt > finishedAt
    LibrarySort.OLDEST -> row.record.finishedAt < finishedAt
    LibrarySort.TITLE -> row.record.shownTitle().lowercase() < title.lowercase()
    LibrarySort.LARGEST -> (row.record.size ?: 0L) > size
    LibrarySort.TITLE_REVERSED -> row.record.shownTitle().lowercase() > title.lowercase()
    LibrarySort.SMALLEST -> (row.record.size ?: 0L) < size
}

/** The picture of a record: the server job's picture (`job:<request>`), else the library item's cover (`item:<id>`, or the item it became); null for the placeholder. */
@Composable
internal fun rememberHistoryArt(record: HistoryRecord, vm: StudioViewModel?): Any? {
    val api = rememberServerApi()
    var model by remember(record.id) { mutableStateOf<Any?>(null) }
    LaunchedEffect(record.id, record.picture, record.itemId) {
        model = withContext(Dispatchers.IO) {
            val ref = record.picture
            val job = ref?.takeIf { it.startsWith("job:") }?.removePrefix("job:")?.let { id -> runCatching { api?.jobPicture(id) }.getOrNull() }
            val itemId = record.itemId ?: ref?.takeIf { it.startsWith("item:") }?.removePrefix("item:")
            job?.let { Uri.fromFile(it) } ?: itemId?.let { id -> runCatching { vm?.lib?.browse?.item(id)?.let { item -> item.artModel() } }.getOrNull() }
        }
    }
    return model
}
