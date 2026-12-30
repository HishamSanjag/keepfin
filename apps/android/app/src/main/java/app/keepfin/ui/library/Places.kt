package app.keepfin.ui.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.CollectionKind
import app.keepfin.ItemQuery
import app.keepfin.LibraryCollection
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.Space
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.SortKey
import app.keepfin.ui.components.EmptyArt
import app.keepfin.ui.components.EmptyState
import app.keepfin.ui.components.FilterPill
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.CardGap
import app.keepfin.ui.media.LocalItemSize
import app.keepfin.ui.media.MediaCard
import app.keepfin.ui.media.PageRef
import app.keepfin.ui.media.ViewButton
import app.keepfin.ui.media.rememberCardWidth
import app.keepfin.ui.media.state
import app.keepfin.ui.theme.rowHeight

/** The places of the Library as one row of chips under its title. */
@Composable
internal fun PlaceChips(place: LibraryPlace, onPlace: (LibraryPlace) -> Unit) {
    LazyRow(Modifier.fillMaxWidth().testTag("library-places"), contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        items(LibraryPlace.entries, key = { it.wire }) { option -> FilterPill(option.label, option == place, { onPlace(option) }, Modifier.testTag("place-${option.wire}")) }
    }
}

/** The line over a list: how much it holds, then View and the list's actions. */
@Composable
private fun ToolRow(words: String, ref: PageRef?, ui: LibraryUi, actions: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(words, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        if (ref != null) ViewButton(ui.vm.prefs.pages, ref)
        actions()
    }
}

private fun count(n: Int, one: String) = if (n == 1) "1 $one" else "$n ${one}s"

@Composable
internal fun PlaceScreen(ui: LibraryUi, place: LibraryPlace, spaces: List<Space>, padding: PaddingValues) {
    Column(Modifier.fillMaxSize().testTag("place-screen-${place.wire}")) {
        when (place) {
            LibraryPlace.Songs -> SongsPlace(ui, padding)
            LibraryPlace.Albums -> {
                val albums by rememberBrowsed(ui.browse, "album-count", 0) { it.albumCount(ItemQuery()) }
                NoSelection(ui)
                ToolRow(count(albums, "album"), PageRef(Page.Albums), ui)
                AlbumList(ui, PageRef(Page.Albums), ItemQuery(), padding) {
                    EmptyState(art = EmptyArt.COLLECTION, title = "No albums yet", body = "Songs with an album tag are grouped here.")
                }
            }
            LibraryPlace.Artists -> { NoSelection(ui); ArtistsView(ui, null, padding) }
            LibraryPlace.Videos -> VideosPlace(ui, padding)
            LibraryPlace.Photos -> PhotosPlace(ui, padding)
            LibraryPlace.Playlists -> { NoSelection(ui); PlaylistsPlace(ui, spaces, padding) }
            LibraryPlace.Spaces -> { NoSelection(ui); AllSpacesScreen(ui, spaces, padding, place = true) }
            LibraryPlace.All -> Unit
        }
    }
}

@Composable
private fun NoSelection(ui: LibraryUi) {
    val none = remember { emptyList<LibraryItem>() }
    SideEffect { ui.selection.publish(none) }
}

@Composable
private fun SongsPlace(ui: LibraryUi, padding: PaddingValues) {
    val ref = PageRef(Page.Songs)
    val base = remember { ItemQuery(songs = true) }
    val total by rememberCount(ui.browse, base)
    val chosen = ui.vm.prefs.pages.state(ref).list ?: return
    val query = remember(chosen.sort, chosen.reverse) { base.sortedBy(chosen) }
    ToolRow(count(total, "song"), ref, ui) { if (total > 0) ListActionsMenu(ui, query, total, "place-menu", "Songs") }
    if (total == 0) EmptyState(art = EmptyArt.LIBRARY, title = "No songs yet", body = "Songs you save show up here.")
    else ItemList(ui, ref, base, padding, header = if (ui.selection.mode) null else ({ PlayButtons(ui, Songs.Rows(query, total)) }))
}

@Composable
private fun VideosPlace(ui: LibraryUi, padding: PaddingValues) {
    val ref = PageRef(Page.Videos)
    val music = ui.vm.musicSpaceIds()
    // a video kept in a music space is a song
    val base = remember(music) { ItemQuery(kinds = setOf(LibraryItemKind.VIDEO), excludeSpaces = music) }
    val total by rememberCount(ui.browse, base)
    ToolRow(count(total, "video"), ref, ui)
    if (total == 0) EmptyState(art = EmptyArt.LIBRARY, title = "No videos yet", body = "Videos you save show up here.")
    else ItemList(ui, ref, base, padding, kind = CardKind.Video)
}

@Composable
private fun PhotosPlace(ui: LibraryUi, padding: PaddingValues) {
    val ref = PageRef(Page.Photos)
    val base = remember { ItemQuery(kinds = setOf(LibraryItemKind.IMAGE)) }
    val total by rememberCount(ui.browse, base)
    ToolRow(count(total, "photo"), ref, ui)
    if (total == 0) EmptyState(art = EmptyArt.LIBRARY, title = "No photos yet", body = "Photos you save show up here.")
    else ItemList(ui, ref, base, padding, kind = CardKind.Photo)
}

/** A playlist of yours, a downloaded one or a smart list, as the Playlists place lists them. */
private class ListEntry(val key: String, val name: String, val line: String, val added: Long, val count: Int, val collection: LibraryCollection?, val route: LibraryRoute)

@Composable
private fun PlaylistsPlace(ui: LibraryUi, spaces: List<Space>, padding: PaddingValues) {
    val ref = PageRef(Page.Playlists)
    val chosen = ui.vm.prefs.pages.state(ref).list ?: return
    val kind = ui.vm.places.playlists
    val snapshot by ui.vm.lib.library.collectAsStateWithLifecycle()
    val entries = remember(snapshot.collections, spaces, kind) {
        val own = snapshot.collections.filter { it.kind == CollectionKind.OWN }
        val downloaded = snapshot.collections.filter { it.kind != CollectionKind.OWN }
        fun of(c: LibraryCollection) = ListEntry(c.id, c.name, collectionCardLine(c, c.itemIds.size), maxOf(c.createdAt, c.updatedAt), c.itemIds.size, c, collectionRoute(c))
        val smart = LibraryViews.Smart.entries.map { ListEntry("smart-" + it.name, it.label, it.hint, 0, 0, null, LibraryRoute.SmartList(it, null)) } +
            spaces.filter { it.smart }.map { ListEntry("space-" + it.id, it.name, "Smart space", 0, 0, null, LibraryRoute.Space(it.id)) }
        when (kind) {
            PlaylistKinds.All -> own.map(::of) + downloaded.map(::of) + smart
            PlaylistKinds.Yours -> own.map(::of)
            PlaylistKinds.Smart -> smart
            PlaylistKinds.Downloaded -> downloaded.map(::of)
        }
    }
    val shown = remember(entries, chosen.sort, chosen.reverse) {
        val sorted = when (chosen.sort) {
            SortKey.Added -> entries.sortedByDescending { it.added }
            SortKey.Count -> entries.sortedByDescending { it.count }
            else -> entries.sortedBy { LibraryViews.fold(it.name) }
        }
        if (chosen.reverse) sorted.asReversed() else sorted
    }
    val covers by rememberByIds(ui.browse, remember(shown) { shown.mapNotNull { it.collection?.let { c -> c.coverItemId ?: c.itemIds.firstOrNull() } } })
    val coverOf = remember(covers) { covers.associateBy { it.id } }
    fun open(e: ListEntry) = ui.vm.openLibraryDetail(e.route)
    LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        items(PlaylistKinds.entries, key = { it.wire }) { option -> FilterPill(option.label, option == kind, { ui.vm.places.choose(option) }, Modifier.testTag("playlists-${option.wire}")) }
    }
    ToolRow(count(shown.size, "playlist"), ref, ui) {
        IconButton(onClick = { ui.sheet(LibrarySheet.NewPlaylist(emptyList())) }, modifier = Modifier.testTag("collections-new")) { Icon(Icons.Outlined.Add, contentDescription = "New playlist") }
    }
    if (shown.isEmpty()) {
        EmptyState(art = EmptyArt.COLLECTION, title = "Nothing here yet", body = "Playlists and albums you download land here, and you can make your own lists.")
        return
    }
    val bottom = padding.calculateBottomPadding() + 24.dp
    CompositionLocalProvider(LocalItemSize provides chosen.size) {
        if (chosen.style == ListStyle.Grid) LazyVerticalGrid(
            GridCells.Adaptive(rememberCardWidth(CardKind.Square)), Modifier.fillMaxSize().testTag("playlists-list"),
            contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = bottom), horizontalArrangement = Arrangement.spacedBy(CardGap), verticalArrangement = Arrangement.spacedBy(CardGap),
        ) {
            items(shown, key = { it.key }) { e ->
                val cover = e.collection?.let { coverOf[it.coverItemId ?: it.itemIds.firstOrNull()] }
                MediaCard(CardKind.Square, e.name, e.line, CardActions({ open(e) }), Modifier.testTag("playlist-${e.key}")) {
                    ArtTile(cover?.artModel(), e.name, LibraryItemKind.AUDIO, Modifier.fillMaxSize(), iconSize = 36.dp)
                }
            }
        } else LazyColumn(Modifier.fillMaxSize().testTag("playlists-list"), contentPadding = PaddingValues(bottom = bottom)) {
            items(shown, key = { it.key }) { e ->
                val collection = e.collection
                if (chosen.style == ListStyle.List && collection != null) CollectionRow(collection, ui)
                else Row(
                    Modifier.fillMaxWidth().heightIn(min = rowHeight(if (chosen.style != ListStyle.List) 48.dp else if (chosen.size == ItemSize.Large) 72.dp else 64.dp)).clickable(role = Role.Button) { open(e) }
                        .testTag("playlist-${e.key}").padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (chosen.style == ListStyle.List) ArtTile(null, e.name, LibraryItemKind.AUDIO, Modifier.size(48.dp))
                    Column(Modifier.weight(1f)) {
                        Text(e.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (chosen.style == ListStyle.List) Text(e.line, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}
