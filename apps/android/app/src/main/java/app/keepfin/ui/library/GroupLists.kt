package app.keepfin.ui.library

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.keepfin.AlbumGroup
import app.keepfin.ArtistGroup
import app.keepfin.ItemQuery
import app.keepfin.ItemOrder
import app.keepfin.LibraryItemKind
import app.keepfin.LibraryKeys
import app.keepfin.LibraryViewsKeys
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListPrefs
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.SortKey
import app.keepfin.ui.UiTags
import app.keepfin.ui.home.FollowToggle
import app.keepfin.ui.media.CardGap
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
import kotlinx.coroutines.launch

/** Albums and artists in the chosen order. They are far fewer than the songs, so a list holds them all. */
object GroupSort {
    private fun name(text: String) = LibraryViewsKeys.fold(text)
    private fun <T> turned(list: List<T>, reverse: Boolean) = if (reverse) list.asReversed() else list

    fun albums(albums: List<AlbumGroup>, sort: SortKey, reverse: Boolean): List<AlbumGroup> = turned(
        when (sort) {
            SortKey.Artist -> albums.sortedWith(compareBy({ name(it.artist) }, { it.year ?: 0 }, { name(it.title) }))
            SortKey.Year -> albums.sortedWith(compareByDescending<AlbumGroup> { it.year ?: 0 }.thenBy { name(it.title) })
            SortKey.Added -> albums.sortedByDescending { it.newest }
            else -> albums.sortedBy { name(it.title) }
        },
        reverse,
    )

    fun artists(artists: List<ArtistGroup>, sort: SortKey, reverse: Boolean): List<ArtistGroup> = turned(
        when (sort) {
            SortKey.Count -> artists.sortedWith(compareByDescending<ArtistGroup> { it.songs }.thenBy { name(it.name) })
            SortKey.Added -> artists.sortedByDescending { it.newest }
            else -> artists.sortedBy { name(it.name) }
        },
        reverse,
    )

    /** A bounded list (a playlist, a collection) in the chosen order; "Its own order" keeps it as it is. */
    fun items(items: List<app.keepfin.LibraryItem>, sort: SortKey, reverse: Boolean): List<app.keepfin.LibraryItem> = turned(
        when (sort) {
            SortKey.Title -> items.sortedBy { name(it.title) }
            SortKey.Artist -> items.sortedWith(compareBy({ name(it.artist ?: it.albumArtist.orEmpty()) }, { name(it.album.orEmpty()) }, { it.disc ?: 1 }, { it.track ?: Int.MAX_VALUE }))
            SortKey.Album -> items.map { LibraryKeys.sortKey(it, ItemOrder.ALBUM) to it }.sortedWith { a, b -> LibraryKeys.compare(a.first, b.first) }.map { it.second }
            SortKey.Added -> items.sortedByDescending { it.addedAt }
            SortKey.Duration -> items.sortedByDescending { it.duration ?: 0.0 }
            SortKey.Plays -> items.sortedByDescending { it.plays }
            SortKey.Size -> items.sortedByDescending { it.size }
            else -> items
        },
        reverse,
    )

    fun <T> jumps(list: List<T>, sort: SortKey, title: (T) -> String, artist: (T) -> String, added: (T) -> Long): List<Jump> = when {
        list.size < JUMP_MIN -> emptyList()
        sort == SortKey.Title -> JumpPlaces.byName(list.map(title))
        sort == SortKey.Artist -> JumpPlaces.byName(list.map(artist))
        sort == SortKey.Added -> JumpPlaces.byDate(list.map(added))
        else -> emptyList()
    }
}

/** A list of groups as cards, rows or lines, with the jump strip beside a long one. */
@Composable
private fun <T> GroupList(
    list: List<T>, prefs: ListPrefs, kind: CardKind, padding: PaddingValues, key: (T) -> Any, jumps: List<Jump>,
    card: @Composable (T) -> Unit, row: @Composable (T) -> Unit, line: @Composable (T) -> Unit, header: (@Composable () -> Unit)? = null,
) {
    val rows: LazyListState = rememberLazyListState()
    val tiles: LazyGridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val grid = prefs.style == ListStyle.Grid
    val ahead = if (header != null) 1 else 0
    val at by remember(jumps, grid) {
        derivedStateOf {
            val first = (if (grid) tiles.firstVisibleItemIndex else rows.firstVisibleItemIndex) - ahead
            jumps.indexOfLast { it.index <= first }.coerceAtLeast(0)
        }
    }
    val bottom = padding.calculateBottomPadding() + 24.dp
    val side: Dp = if (jumps.size > 1) JumpStripWidth else 0.dp
    CompositionLocalProvider(LocalItemSize provides prefs.size) {
        Box(Modifier.fillMaxSize()) {
            if (grid) LazyVerticalGrid(
                GridCells.Adaptive(rememberCardWidth(kind)), Modifier.fillMaxSize().testTag(UiTags.LIB_LIST), state = tiles,
                contentPadding = PaddingValues(start = 12.dp, end = maxOf(12.dp, side), top = 4.dp, bottom = bottom),
                horizontalArrangement = Arrangement.spacedBy(CardGap), verticalArrangement = Arrangement.spacedBy(CardGap),
            ) {
                if (header != null) item(span = { GridItemSpan(maxLineSpan) }, key = "head") { header() }
                items(list, key = key) { card(it) }
            } else LazyColumn(Modifier.fillMaxSize().testTag(UiTags.LIB_LIST), state = rows, contentPadding = PaddingValues(end = side, bottom = bottom)) {
                if (header != null) item("head") { header() }
                items(list, key = key) { if (prefs.style == ListStyle.Compact) line(it) else row(it) }
            }
            JumpStrip(jumps, at, onJump = { jump -> scope.launch { if (grid) tiles.scrollToItem(jump.index + ahead) else rows.scrollToItem(jump.index + ahead) } })
        }
    }
}

@Composable
private fun GroupRow(title: String, line: String, tag: String, art: @Composable (Modifier) -> Unit, onClick: () -> Unit) {
    val large = LocalItemSize.current == ItemSize.Large
    Row(
        Modifier.fillMaxWidth().heightIn(min = rowHeight(if (large) 72.dp else 64.dp)).clickable(role = Role.Button, onClick = onClick).testTag(tag).padding(horizontal = 16.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        art(Modifier.size(if (large) 60.dp else 52.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun GroupLine(title: String, line: String, tag: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = rowHeight(48.dp)).clickable(role = Role.Button, onClick = onClick).testTag(tag).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1.4f))
        Text(line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

/** The groups read first, so a very large library shows its first screens at once while the rest is read. */
private const val FIRST_GROUPS = 120

/** The library gives groups by name, so only then are the first ones it gives the first of the list. */
private fun startsByName(list: ListPrefs) = list.sort == SortKey.Title && !list.reverse

/** The albums of [query] as the page's saved choices say. [empty] shows when there is none. */
@Composable
fun AlbumList(ui: LibraryUi, ref: PageRef, query: ItemQuery, padding: PaddingValues, empty: @Composable () -> Unit) {
    val prefs = ui.vm.prefs.pages.state(ref).list ?: return
    val start by rememberBrowsed<List<AlbumGroup>?>(ui.browse, query, null) { it.albums(query, null, FIRST_GROUPS) }
    val whole by rememberBrowsed<List<AlbumGroup>?>(ui.browse, query, null) { it.albums(query, null, Int.MAX_VALUE) }
    val all = whole ?: start?.takeIf { it.size < FIRST_GROUPS || startsByName(prefs) } ?: return
    if (all.isEmpty()) { empty(); return }
    val list = remember(all, prefs.sort, prefs.reverse) { GroupSort.albums(all, prefs.sort, prefs.reverse) }
    val jumps = remember(list, prefs.sort) { if (whole == null) emptyList() else GroupSort.jumps(list, prefs.sort, { it.title }, { it.artist }, { it.newest }) }
    fun open(a: AlbumGroup) = ui.vm.openLibraryDetail(LibraryRoute.Album(a.space, a.routeKey))
    fun line(a: AlbumGroup) = listOfNotNull(a.artist, a.year?.toString(), if (a.tracks == 1) "1 song" else "${a.tracks} songs").joinToString(" · ")
    GroupList(
        list, prefs, CardKind.Square, padding, { it.key }, jumps,
        card = { AlbumCard(it, Modifier.testTag(UiTags.album(it.routeKey))) { open(it) } },
        row = { a -> GroupRow(a.title, line(a), UiTags.album(a.routeKey), { ArtTile(a.cover?.artModel(), a.title, LibraryItemKind.AUDIO, it) }) { open(a) } },
        line = { a -> GroupLine(a.title, a.artist, UiTags.album(a.routeKey)) { open(a) } },
    )
}

/** The artists of [query] as the page's saved choices say, each with a one-tap Follow. */
@Composable
fun ArtistGroupList(ui: LibraryUi, ref: PageRef, query: ItemQuery, padding: PaddingValues, space: String?, empty: @Composable () -> Unit) {
    val prefs = ui.vm.prefs.pages.state(ref).list ?: return
    val start by rememberBrowsed<List<ArtistGroup>?>(ui.browse, query, null) { it.artists(query, null, FIRST_GROUPS) }
    val whole by rememberBrowsed<List<ArtistGroup>?>(ui.browse, query, null) { it.artists(query, null, Int.MAX_VALUE) }
    val all = whole ?: start?.takeIf { it.size < FIRST_GROUPS || startsByName(prefs) } ?: return
    if (all.isEmpty()) { empty(); return }
    val list = remember(all, prefs.sort, prefs.reverse) { GroupSort.artists(all, prefs.sort, prefs.reverse) }
    val jumps = remember(list, prefs.sort) { if (whole == null) emptyList() else GroupSort.jumps(list, prefs.sort, { it.name }, { it.name }, { it.newest }) }
    fun open(a: ArtistGroup) = ui.vm.openLibraryDetail(LibraryRoute.Artist(space ?: "", a.name))
    fun counts(a: ArtistGroup) = listOfNotNull(if (a.albums == 1) "1 album" else "${a.albums} albums".takeIf { a.albums > 0 }, if (a.songs == 1) "1 song" else "${a.songs} songs").joinToString(" · ")
    GroupList(
        list, prefs, CardKind.Round, padding, { it.key }, jumps,
        card = { a ->
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                ArtistCard(a, Modifier.testTag("artist-${a.name}")) { open(a) }
                if (a.key.isNotEmpty()) FollowToggle(ui.vm, a.name)
            }
        },
        row = { a -> ArtistRow(ui, space.orEmpty(), a.name, a.cover?.artModel(), counts(a), failed = false, inLibrary = true, followable = a.key.isNotEmpty()) },
        line = { a -> GroupLine(a.name, counts(a), "artist-${a.name}") { open(a) } },
    )
}
