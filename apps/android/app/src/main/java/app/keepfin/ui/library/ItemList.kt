package app.keepfin.ui.library

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.paging.Pager
import androidx.paging.PagingConfig
import androidx.paging.PagingData
import androidx.paging.compose.collectAsLazyPagingItems
import androidx.paging.compose.itemContentType
import androidx.paging.compose.itemKey
import androidx.paging.insertSeparators
import androidx.paging.map
import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.LibraryItem
import app.keepfin.LibraryKeys
import app.keepfin.PageKey
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.ListPrefs
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.SortKey
import app.keepfin.ui.UiTags
import app.keepfin.ui.media.CardGap
import app.keepfin.ui.media.ItemCard
import app.keepfin.ui.media.JUMP_MIN
import app.keepfin.ui.media.Jump
import app.keepfin.ui.media.JumpPlaces
import app.keepfin.ui.media.JumpStrip
import app.keepfin.ui.media.JumpStripWidth
import app.keepfin.ui.media.LocalItemSize
import app.keepfin.ui.media.PageRef
import app.keepfin.ui.media.rememberCardWidth
import app.keepfin.ui.media.state
import app.keepfin.ui.theme.rowHeight
import app.keepfin.ui.theme.tabular
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** The order the index reads for a chosen sort. "Its own order" is the order inside an album. */
fun orderOf(sort: SortKey): ItemOrder = when (sort) {
    SortKey.Added, SortKey.Year, SortKey.Count -> ItemOrder.ADDED
    SortKey.Title -> ItemOrder.TITLE
    SortKey.Artist -> ItemOrder.ARTIST
    SortKey.Album -> ItemOrder.ALBUM
    SortKey.Duration -> ItemOrder.DURATION
    SortKey.Size -> ItemOrder.SIZE
    SortKey.Plays -> ItemOrder.MOST_PLAYED
    SortKey.Order -> ItemOrder.TRACK
}

fun ItemQuery.sortedBy(list: ListPrefs): ItemQuery = copy(order = orderOf(list.sort), reverse = list.reverse)

/** A list's place in memory: its items, and a month's name between them where the page is grouped by date. */
private sealed interface Cell {
    class Item(val item: LibraryItem) : Cell
    class Month(val key: Int, val title: String) : Cell
}

private class Source { @Volatile var current: ItemSource? = null }

/** Where a paged list begins. A new one for every jump, so going to the same place again starts there again. */
private class Start(val key: PageKey?)

@Composable
private fun rememberCells(ui: LibraryUi, query: ItemQuery, start: Start, months: Boolean): androidx.paging.compose.LazyPagingItems<Cell> {
    val browse = ui.browse
    val source = remember(browse, query, start) { Source() }
    val flow = remember(browse, query, start, months) {
        Pager(PagingConfig(pageSize = 40, prefetchDistance = 40, enablePlaceholders = false, initialLoadSize = 80, maxSize = 400), initialKey = start.key) {
            ItemSource(browse, query).also { source.current = it }
        }.flow.map { data ->
            val cells: PagingData<Cell> = data.map { Cell.Item(it) }
            if (!months) cells else cells.insertSeparators { a, b ->
                val next = (b as? Cell.Item)?.item?.addedAt ?: return@insertSeparators null
                val key = JumpPlaces.monthKey(next)
                if ((a as? Cell.Item)?.item?.addedAt?.let(JumpPlaces::monthKey) == key) null else Cell.Month(key, JumpPlaces.monthTitle(next))
            }
        }
    }
    val cells = flow.collectAsLazyPagingItems()
    LaunchedEffect(browse, query, start) {
        browse.changes.drop(1).collectLatest {
            if (!browse.cheap) delay(120) // a burst of changes reloads once
            source.current?.invalidate()
        }
    }
    return cells
}

/** The places a long list's strip offers for its sort; none for a short list or a sort without places. */
@Composable
private fun rememberJumps(ui: LibraryUi, query: ItemQuery, sort: SortKey, reverse: Boolean, count: Int): List<Jump> {
    if (count < JUMP_MIN) return emptyList()
    return when (sort) {
        SortKey.Title, SortKey.Artist, SortKey.Album -> remember(sort, reverse) { JumpPlaces.letters(sort, reverse) }
        SortKey.Added -> {
            val newest by rememberTop(ui.browse, query.copy(order = ItemOrder.ADDED, reverse = false), 1)
            val oldest by rememberTop(ui.browse, query.copy(order = ItemOrder.ADDED, reverse = true), 1)
            remember(newest, oldest, reverse) {
                val from = newest.firstOrNull()?.addedAt
                val to = oldest.firstOrNull()?.addedAt
                if (from == null || to == null) emptyList() else JumpPlaces.months(from, to, reverse)
            }
        }
        else -> emptyList()
    }
}

/** Where the strip stands for the item on screen. */
private fun placeOf(jumps: List<Jump>, item: LibraryItem?, sort: SortKey): Int {
    if (item == null || jumps.isEmpty()) return 0
    val at = when (sort) {
        SortKey.Added -> jumps.indexOfFirst { it.label == JumpPlaces.monthTitle(item.addedAt) || it.label == JumpPlaces.monthTitle(item.addedAt).substringAfterLast(' ') }
        else -> {
            val letter = JumpPlaces.letterOf(when (sort) { SortKey.Artist -> item.artist ?: item.albumArtist; SortKey.Album -> item.album; else -> item.title })
            jumps.indexOfFirst { it.label == letter }
        }
    }
    return at.coerceAtLeast(0)
}

/**
 * The items of a list page as its saved choices say: a grid of cards, rows with pictures or lines of words, in the chosen order.
 * A long list has the jump strip; photos by date are grouped by month. [header] rows come before the items.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ItemList(
    ui: LibraryUi,
    ref: PageRef,
    base: ItemQuery,
    padding: PaddingValues,
    modifier: Modifier = Modifier,
    kind: CardKind = CardKind.Square,
    header: (@Composable () -> Unit)? = null,
) {
    val list = ui.vm.prefs.pages.state(ref).list ?: return
    val query = remember(base, list.sort, list.reverse) { base.sortedBy(list) }
    val count by rememberCount(ui.browse, query)
    val published = count
    SideEffect { ui.selection.publishQuery(query, published) }
    // the row on screen and the list it belongs to, so a list that comes back reopens there
    var place by rememberSaveable { mutableStateOf<PageKey?>(null) }
    val listed = query.toString()
    var start by remember(query) { mutableStateOf(Start(place?.takeIf { it.first() == listed }?.drop(1))) }
    val months = ref.page == Page.Photos && list.sort == SortKey.Added
    val cells = rememberCells(ui, query, start, months)
    val jumps = rememberJumps(ui, query, list.sort, list.reverse, count)
    val playing = rememberPlayingId(ui)
    val rows = rememberLazyListState()
    val tiles = rememberLazyGridState()
    val grid = list.style == ListStyle.Grid
    val ahead = if (header != null) 1 else 0
    fun firstIndex() = if (grid) tiles.firstVisibleItemIndex else rows.firstVisibleItemIndex
    fun shown(): LibraryItem? {
        val first = (firstIndex() - ahead).coerceAtLeast(0)
        return (first until minOf(first + 4, cells.itemCount)).firstNotNullOfOrNull { (cells.peek(it) as? Cell.Item)?.item }
    }
    val at by remember(jumps, grid, ahead, cells, list.sort) { derivedStateOf { placeOf(jumps, shown(), list.sort) } }
    LaunchedEffect(cells) {
        val key = start.key ?: return@LaunchedEffect
        snapshotFlow { cells.itemCount }.first { it > 0 }
        val turned = query.order.descending != query.reverse
        val loaded = cells.itemSnapshotList.items.filterIsInstance<Cell.Item>()
        val target = (loaded.firstOrNull { LibraryKeys.compare(ui.browse.keyOf(it.item, query.order), key).let { c -> if (turned) c <= 0 else c >= 0 } } ?: loaded.last()).item.id
        fun indexOfTarget() = cells.itemSnapshotList.indexOfFirst { (it as? Cell.Item)?.item?.id == target }
        suspend fun show() { val at = indexOfTarget() + ahead; if (grid) tiles.scrollToItem(at) else rows.scrollToItem(at) }
        val first = indexOfTarget()
        show()
        // too few rows after it to fill the screen: it can only move up once the rows before it are there
        if (firstIndex() == first + ahead) return@LaunchedEffect
        snapshotFlow { indexOfTarget() > first || cells.loadState.prepend.endOfPaginationReached }.first { it }
        show()
    }
    LaunchedEffect(cells, grid, ahead) {
        snapshotFlow { shown()?.let { it to (firstIndex() == 0 && (ahead > 0 || start.key == null)) } }.filterNotNull().collect { (item, top) ->
            place = if (top) null else listOf<Any>(listed) + ui.browse.keyOf(item, query.order)
        }
    }
    val bottom = padding.calculateBottomPadding() + 24.dp
    val side = if (jumps.size > 1) JumpStripWidth else 0.dp
    CompositionLocalProvider(LocalItemSize provides list.size) {
        Box(modifier.fillMaxSize()) {
            if (grid) LazyVerticalGrid(
                GridCells.Adaptive(rememberCardWidth(kind)), Modifier.fillMaxSize().testTag(UiTags.LIB_LIST), state = tiles,
                contentPadding = PaddingValues(start = 12.dp, end = maxOf(12.dp, side), bottom = bottom),
                horizontalArrangement = Arrangement.spacedBy(CardGap), verticalArrangement = Arrangement.spacedBy(CardGap),
            ) {
                if (header != null) item(span = { GridItemSpan(maxLineSpan) }, key = "head") { header() }
                items(
                    cells.itemCount, key = cells.itemKey { cellKey(it) }, contentType = cells.itemContentType { it::class },
                    span = { GridItemSpan(if (cells.peek(it) is Cell.Month) maxLineSpan else 1) },
                ) { index ->
                    when (val cell = cells[index]) {
                        is Cell.Month -> MonthHeading(cell.title, 4)
                        is Cell.Item -> ItemCard(cell.item, ui, selectable = true) { ui.playFrom(query, cell.item) }
                        null -> {}
                    }
                }
            } else LazyColumn(
                Modifier.fillMaxSize().testTag(UiTags.LIB_LIST), state = rows, contentPadding = PaddingValues(end = side, bottom = bottom),
            ) {
                if (header != null) item("head") { header() }
                items(cells.itemCount, key = cells.itemKey { cellKey(it) }, contentType = cells.itemContentType { it::class }) { index ->
                    when (val cell = cells[index]) {
                        is Cell.Month -> MonthHeading(cell.title, 16)
                        is Cell.Item -> {
                            val item = cell.item
                            if (list.style == ListStyle.Compact) CompactRow(item, ui, playing.value == item.id) { ui.playFrom(query, item) }
                            else ItemRow(item, ui, subtitleOf(item), playing = playing.value == item.id, onClick = { ui.playFrom(query, item) })
                        }
                        null -> {}
                    }
                }
            }
            JumpStrip(jumps, at, onJump = { start = Start(it.key) })
        }
    }
}

private fun cellKey(cell: Cell): Any = when (cell) {
    is Cell.Item -> cell.item.id
    is Cell.Month -> "month-${cell.key}"
}

@Composable
private fun MonthHeading(title: String, start: Int) {
    Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = start.dp, top = 12.dp, bottom = 4.dp).semantics { heading() })
}

/** One line of words without a picture: the title, then the artist (or what else tells it apart) and the length. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CompactRow(item: LibraryItem, ui: LibraryUi, playing: Boolean, number: String? = null, onClick: () -> Unit) {
    val selection = ui.selection
    val picked = item.id in selection.ids
    val selectable = LocalSelectable.current
    val from = LocalOwnCollection.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = rowHeight(48.dp))
            .combinedClickable(
                role = Role.Button, onClickLabel = if (selection.mode) "Select" else "Play",
                onClick = { if (selection.mode) selection.toggle(item.id) else onClick() },
                onLongClickLabel = if (selectable) "Select" else "More actions",
                onLongClick = { if (selectable) selection.start(item.id) else ui.sheet(LibrarySheet.Actions(item, from)) },
            )
            .then(if (picked) Modifier.background(MaterialTheme.colorScheme.primaryContainer) else Modifier)
            .semantics { if (selection.mode) selected = picked }
            .testTag(UiTags.libItem(item.id)).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        number?.let { Text(it, style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Text(
            item.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
            color = if (playing) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1.4f),
        )
        Text(
            subtitleOf(item), style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
        )
    }
}
