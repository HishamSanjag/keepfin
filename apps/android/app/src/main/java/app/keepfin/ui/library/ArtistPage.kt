package app.keepfin.ui.library

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.AlbumGroup
import app.keepfin.ArtistGroup
import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.LibraryKeys
import app.keepfin.LibraryViewsKeys
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Page
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.EmptyArt
import app.keepfin.ui.components.EmptyState
import app.keepfin.ui.home.ArtistFollowButton
import app.keepfin.ui.media.EditBar
import app.keepfin.ui.media.EditPageButton
import app.keepfin.ui.media.LocalItemSize
import app.keepfin.ui.media.PageRef
import app.keepfin.ui.media.SectionSpec
import app.keepfin.ui.media.editSections
import app.keepfin.ui.media.rememberPageEditor
import app.keepfin.ui.media.state
import app.keepfin.ui.media.viewSection
import sh.calvin.reorderable.rememberReorderableLazyListState

private class ArtistData(val group: ArtistGroup, val albums: List<AlbumGroup>, val songs: List<LibraryItem>, val videos: List<LibraryItem>)

private const val TOP_SONGS = 5

/** An artist: most played, albums, videos and all songs, arranged as the person has the artist page. */
@Composable
fun ArtistScreen(ui: LibraryUi, route: LibraryRoute.Artist, padding: PaddingValues) {
    val space = route.space.takeIf { it.isNotBlank() }
    val music = ui.vm.musicSpaceIds()
    val read by rememberBrowsed<Loaded<ArtistData>?>(ui.browse, route, null) { browse ->
        // songs without an artist are shown under a name but kept under the empty key
        val group = browse.artist(LibraryViewsKeys.fold(route.name), space)
            ?: if (route.name == LibraryKeys.UNKNOWN_ARTIST) browse.artist("", space) else null
        Loaded(
            group?.let { g ->
                val key = g.key
                val spaces = listOfNotNull(space)
                ArtistData(
                    g, browse.albumsOfArtist(key, space), browse.top(ItemQuery(spaces = spaces, artist = key, songs = true, order = ItemOrder.ARTIST), 5000),
                    // a video kept in a music space is one of the songs
                    if (key.isEmpty()) emptyList() else browse.top(ItemQuery(spaces = spaces, artist = key, kinds = setOf(LibraryItemKind.VIDEO), excludeSpaces = music), 100),
                )
            },
        )
    }
    val reading = read ?: return
    val loaded = reading.value
    SideEffect { loaded?.let { ui.selection.publish(it.songs) } }
    if (loaded == null) {
        Column(Modifier.fillMaxSize()) {
            DetailHeader(ui, route.name, null)
            EmptyState(art = EmptyArt.COLLECTION, title = "No songs by this artist", body = "They were moved or deleted.")
        }
        return
    }
    val ref = PageRef(Page.Artist)
    val chosen = ui.vm.prefs.pages.state(ref).list ?: return
    val songs = remember(loaded, chosen.sort, chosen.reverse) { GroupSort.items(loaded.songs, chosen.sort, chosen.reverse) }
    val top = remember(loaded) { loaded.songs.filter { it.plays > 0 }.sortedByDescending { it.plays }.take(TOP_SONGS) }
    val editor = rememberPageEditor(Page.Artist, ui.vm.prefs)
    val player by ui.vm.player.ui.collectAsStateWithLifecycle()
    val lines = chosen.style == ListStyle.Compact
    val facts = "${loaded.albums.size} albums · ${songs.size} songs · ${LibraryViews.spoken(LibraryViews.totalDuration(songs))}"
    val sections = editor.sections.mapNotNull { pref ->
        when (pref.id) {
            "top-songs" -> SectionSpec(pref.id, "Most played", CardKind.Square, top.map { item -> itemEntry(item, ui) { ui.vm.play(top, top.indexOf(item)) } })
            "albums" -> SectionSpec(pref.id, "Albums", CardKind.Square, loaded.albums.map { albumEntry(it, ui) })
            "videos" -> SectionSpec(pref.id, "Videos", CardKind.Video, loaded.videos.map { item -> itemEntry(item, ui) { ui.vm.play(loaded.videos, loaded.videos.indexOf(item)) } })
            "songs" -> SectionSpec(
                pref.id, "Songs", CardKind.Square, songs.take(TOP_SONGS).map { item -> itemEntry(item, ui) { ui.vm.play(songs, songs.indexOf(item)) } },
                rows = {
                    itemsIndexed(songs, key = { _, it -> "song-" + it.id }, contentType = { _, _ -> "song" }) { index, song ->
                        CompositionLocalProvider(LocalItemSize provides chosen.size) {
                            if (lines) CompactRow(song, ui, player.current?.id == song.id) { ui.vm.play(songs, index) }
                            else ItemRow(song, ui, subtitleOf(song), playing = player.current?.id == song.id, onClick = { ui.vm.play(songs, index) })
                        }
                    }
                },
            )
            else -> null
        }?.let { pref to it }
    }
    DetailPage(
        ui, ref, route.name, "Artist", facts, songs, route.space, circle = true, extra = if (loaded.group.key.isEmpty()) null else ({ ArtistFollowButton(ui.vm, route.name) }),
        actions = { androidx.compose.foundation.layout.Row { EditPageButton(editor, "Artist"); ListActionsMenu(ui, songs, "artist-menu", route.name) } },
    ) { listState, head ->
        val reorder = rememberReorderableLazyListState(listState) { from, to ->
            val moving = (from.key as? String)?.removePrefix("section-")
            val target = (to.key as? String)?.takeIf { it.startsWith("section-") }?.removePrefix("section-")
            if (moving != null && target != null) editor.drag(moving, target)
        }
        Column(Modifier.fillMaxSize()) {
            LazyColumn(Modifier.weight(1f).testTag(UiTags.LIB_LIST), state = listState, contentPadding = PaddingValues(bottom = padding.calculateBottomPadding() + 24.dp)) {
                item("artist-head", contentType = "head") { head() }
                if (editor.editing) editSections(editor, reorder, sections) else sections.forEach { (pref, spec) -> viewSection(pref, spec) }
            }
            if (editor.editing) EditBar(ui.vm.prefs, editor)
        }
    }
}
