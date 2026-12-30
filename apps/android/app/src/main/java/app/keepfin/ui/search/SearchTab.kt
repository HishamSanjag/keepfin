package app.keepfin.ui.search

import app.keepfin.core.layout.Page
import app.keepfin.core.layout.SectionPref
import app.keepfin.ui.library.CompactRow
import app.keepfin.ui.library.albumEntry
import app.keepfin.ui.library.artistEntry
import app.keepfin.ui.library.itemEntry
import app.keepfin.ui.library.musicVideoEntry
import app.keepfin.ui.media.EditPageButton
import app.keepfin.ui.media.Entry
import app.keepfin.ui.media.SectionHeader
import app.keepfin.ui.media.SectionSpec
import app.keepfin.ui.media.editSections
import app.keepfin.ui.media.rememberPageEditor
import app.keepfin.ui.media.viewSection
import app.keepfin.ui.model.ScrollToTopOnTap
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.IconButton
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import sh.calvin.reorderable.rememberReorderableLazyListState
import app.keepfin.ui.theme.heading
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.PlayCircleOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.foundation.layout.fillMaxSize
import app.keepfin.AlbumGroup
import app.keepfin.ArtistGroup
import app.keepfin.LibraryCollection
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.SectionStyle
import app.keepfin.ui.library.MusicVideoEntry
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.EditBar
import app.keepfin.ui.media.ItemCard
import app.keepfin.ui.media.MediaCard
import app.keepfin.ui.media.SectionHead
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.ui.Links
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.EmptyArt
import app.keepfin.ui.components.EmptyState
import app.keepfin.ui.components.FilterPill
import app.keepfin.ui.components.RowTextAction
import app.keepfin.ui.components.ScreenTitle
import androidx.paging.compose.LazyPagingItems
import androidx.paging.compose.itemContentType
import androidx.paging.compose.itemKey
import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.core.spaces.MusicVideoRows
import app.keepfin.ui.library.MusicVideoRowItem
import app.keepfin.ui.library.rememberAlbums
import app.keepfin.ui.library.rememberMusicVideos
import app.keepfin.ui.library.rememberArtists
import app.keepfin.ui.library.rememberBrowsed
import app.keepfin.ui.library.rememberCount
import app.keepfin.ui.library.rememberItem
import app.keepfin.ui.library.rememberItemPaging
import app.keepfin.ui.library.rememberPlayingId
import app.keepfin.ui.library.rememberTop
import app.keepfin.ui.library.LibraryViews
import androidx.compose.runtime.LaunchedEffect
import app.keepfin.ui.library.ArtTile
import app.keepfin.ui.library.ItemRow
import app.keepfin.ui.library.LibraryRoute
import app.keepfin.ui.library.LibraryUi
import app.keepfin.ui.library.LocalSelectable
import app.keepfin.ui.library.SearchField
import app.keepfin.ui.library.artModel
import app.keepfin.ui.library.collectionCardLine
import app.keepfin.ui.library.collectionRoute
import app.keepfin.ui.library.subtitleOf
import app.keepfin.ui.theme.tabular

private const val GROUP_LIMIT = 5

/** How many cards a group shows in the overview before See all. */
private const val CARD_LIMIT = 12

/**
 * Search: your library first (songs, videos, photos, albums, artists, playlists, with a filter row), then "Search YouTube for ..."
 * below, which opens the download flow on YouTube's results. A pasted link goes straight to capture.
 */
@Composable
fun SearchTab(vm: StudioViewModel, ui: LibraryUi, contentPadding: PaddingValues, modifier: Modifier = Modifier) {
    val snapshot by vm.lib.library.collectAsStateWithLifecycle()
    val playing = rememberPlayingId(ui)
    val browse = ui.browse
    val query = vm.searchQuery
    var filter by rememberSaveable { mutableStateOf(SearchFilter.ALL) }
    val typed = query.isNotBlank()
    val isLink = remember(query) { Links.extract(query).isNotEmpty() }
    val shown = if (filter == SearchFilter.ALL) GROUP_LIMIT else Int.MAX_VALUE
    // each group is its own query on the index: the first rows for the overview, a Paging list behind "See all"
    // songs: audio, and videos kept in a music space (Songs.isSong), as on Windows
    val songsQ = remember(query) { ItemQuery(text = query, songs = true, order = ItemOrder.ADDED) }
    // a video kept in a music space is a song: it is under Songs only
    val musicSpaces = vm.musicSpaceIds()
    val videosQ = remember(query, musicSpaces) { ItemQuery(text = query, kinds = setOf(LibraryItemKind.VIDEO), excludeSpaces = musicSpaces, order = ItemOrder.ADDED) }
    val photosQ = remember(query) { ItemQuery(text = query, kinds = setOf(LibraryItemKind.IMAGE), order = ItemOrder.ADDED) }
    val albumsQ = remember(query) { ItemQuery(text = query, textColumns = "album artist") }
    val artistsQ = remember(query) { ItemQuery(text = query, textColumns = "artist") }
    val songCount by rememberCount(browse, if (typed) songsQ else ItemQuery(ids = emptySet()))
    val videoCount by rememberCount(browse, if (typed) videosQ else ItemQuery(ids = emptySet()))
    val photoCount by rememberCount(browse, if (typed) photosQ else ItemQuery(ids = emptySet()))
    val albumCount by rememberBrowsed(browse, albumsQ to typed, 0) { if (typed) it.albumCount(albumsQ) else 0 }
    val artistCount by rememberBrowsed(browse, artistsQ to typed, 0) { if (typed) it.artistCount(artistsQ) else 0 }
    val terms = remember(query) { LibraryViews.terms(query) }
    val playlists = remember(snapshot.collections, terms) { if (terms.isEmpty()) emptyList() else snapshot.collections.filter { c -> terms.all { LibraryViews.fold(c.name).contains(it) } } }
    val focus = filter
    val songRows by rememberTop(browse, songsQ, if (typed && focus == SearchFilter.ALL) shown else 0)
    val videoRows by rememberTop(browse, videosQ, if (typed && focus == SearchFilter.ALL) CARD_LIMIT else 0)
    // the newest rows may leave out the one with the very title
    val titled by rememberBrowsed(browse, Triple(songsQ, videosQ, typed), emptyList<LibraryItem>()) { if (typed) SearchLogic.titled(it, songsQ, query) + SearchLogic.titled(it, videosQ, query) else emptyList() }
    // a song's music video is a video too: it shows with the Videos
    val musicVideos by rememberMusicVideos(browse, query, if (typed && (focus == SearchFilter.ALL || focus == SearchFilter.VIDEOS)) 500 else 0)
    val photoRows by rememberTop(browse, photosQ, if (typed && focus == SearchFilter.ALL) CARD_LIMIT else 0)
    val songsPaged = if (typed && focus == SearchFilter.SONGS) rememberItemPaging(browse, songsQ) else null
    val videosPaged = if (typed && focus == SearchFilter.VIDEOS) rememberItemPaging(browse, videosQ) else null
    val photosPaged = if (typed && focus == SearchFilter.PHOTOS) rememberItemPaging(browse, photosQ) else null
    val albumRows = if (typed && (focus == SearchFilter.ALL || focus == SearchFilter.ALBUMS)) rememberAlbums(ui, albumsQ) else null
    val artistRows = if (typed && (focus == SearchFilter.ALL || focus == SearchFilter.ARTISTS)) rememberArtists(ui, artistsQ) else null
    val total = songCount + videoCount + musicVideos.size + photoCount + albumCount + artistCount + playlists.size
    fun countOf(f: SearchFilter) = when (f) {
        SearchFilter.ALL -> total
        SearchFilter.VIDEOS -> videoCount + musicVideos.size
        SearchFilter.SONGS -> songCount
        SearchFilter.PHOTOS -> photoCount
        SearchFilter.ALBUMS -> albumCount
        SearchFilter.ARTISTS -> artistCount
        SearchFilter.PLAYLISTS -> playlists.size
    }
    val editor = rememberPageEditor(Page.Search, vm.prefs)
    val cards = SearchCards(
        ui, vm, videoRows, videoCount, musicVideos, artistRows?.items.orEmpty(), artistCount, albumRows?.items.orEmpty(), albumCount, playlists,
        photoRows, photoCount,
    )
    val sections = editor.sections.mapNotNull { pref ->
        val rows = SongRows(songRows, songCount, pref.style, { item -> ui.playFrom(songsQ, item) }, playing.value)
        searchSection(pref.id, cards, rows) { filter = it }?.let { pref to it }
    }
    val recorded by rememberUpdatedState(query)
    DisposableEffect(Unit) { onDispose { vm.prefs.rememberSearch(recorded) } }
    val listState = rememberLazyListState()
    ScrollToTopOnTap(vm.places, listState)
    val reorder = rememberReorderableLazyListState(listState) { from, to ->
        val moving = (from.key as? String)?.removePrefix("section-")
        val target = (to.key as? String)?.takeIf { it.startsWith("section-") }?.removePrefix("section-")
        if (moving != null && target != null) editor.drag(moving, target)
    }
    CompositionLocalProvider(LocalSelectable provides false) {
        // pinned: the title and the field stay while the results scroll
        Column(modifier.fillMaxSize()) {
        app.keepfin.ui.TabHeader(vm, "Search", null, search = false, extra = { EditPageButton(editor, "Search") })
        SearchField(
            query, { next -> if (next.isEmpty()) vm.prefs.rememberSearch(query); vm.typeSearch(next) }, "Search your library, or paste a link",
            Modifier.padding(horizontal = 16.dp, vertical = 6.dp).testTag(UiTags.SEARCH_FIELD), onSearch = { vm.prefs.rememberSearch(query) },
        )
        LazyColumn(Modifier.weight(1f).fillMaxWidth().testTag(UiTags.SEARCH_SCREEN), state = listState, contentPadding = PaddingValues(bottom = contentPadding.calculateBottomPadding() + 16.dp)) {
            if (editor.editing) {
                editSections(editor, reorder, sections)
                return@LazyColumn
            }
            if (!typed) {
                recentSearches(vm.prefs.recentSearches, vm::typeSearch, vm.prefs::forgetSearch)
                item("hint", contentType = "empty") {
                    EmptyState(
                        art = EmptyArt.SEARCH, title = "Find anything you saved",
                        body = "Songs, videos, photos, albums, artists and playlists in your library show up as you type. You can search YouTube from here too.",
                        modifier = Modifier.fillMaxWidth().heightIn(min = 280.dp).testTag(UiTags.EMPTY_STATE),
                    )
                }
                return@LazyColumn
            }
            if (isLink) item("link", contentType = "online") {
                OnlineRow("Download this link", "Opens the quality picker", Icons.Outlined.Download, Modifier.testTag(UiTags.SEARCH_ONLINE + "-link")) { vm.routeBox(query) }
            }
            item("chips", contentType = "chips") {
                LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    items(SearchFilter.entries, key = { it.wire }) { option ->
                        FilterPill(option.label, option == filter, { filter = option }, Modifier.testTag(UiTags.searchChip(option.wire)))
                    }
                }
            }
            if (filter == SearchFilter.ALL && total > 0) item("top", contentType = "top") {
                TopResult(cards, songRows, titled, query) { ui.playFrom(songsQ, it) }
            }
            item("lib-head", contentType = "head") {
                Text("In your library", style = MaterialTheme.typography.heading, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 2.dp).testTag(UiTags.SEARCH_LIBRARY).semantics { heading() })
            }
            val any = countOf(filter) > 0
            if (!any) item("none", contentType = "note") {
                Text(
                    if (total == 0) "Nothing in your library matches “${query.trim()}”." else "No ${filter.label.lowercase()} match “${query.trim()}”.",
                    style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp).testTag(UiTags.SEARCH_NONE),
                )
            }
            if (filter == SearchFilter.SONGS) itemRowsGroup("songs", "Songs", songCount, songRows, songsPaged, shown, { filter = SearchFilter.SONGS }) { item ->
                ItemRow(item, ui, subtitleOf(item), playing = playing.value == item.id, onClick = { ui.playFrom(songsQ, item) })
            }
            if (filter == SearchFilter.ALL) {
                sections.forEach { (pref, spec) ->
                    viewSection(pref, spec)
                    // a song's music video is a video too: it follows the Videos
                    if (pref.id == "videos") viewSection(SectionPref("musicvideos", true, SectionStyle.Row), musicVideoSection(cards) { filter = it })
                }
            } else {
                if (filter == SearchFilter.VIDEOS) {
                    itemRowsGroup("videos", "Videos", videoCount, videoRows, videosPaged, shown, { filter = SearchFilter.VIDEOS }) { item ->
                        ItemRow(item, ui, subtitleOf(item), onClick = { ui.vm.play(listOf(item), 0) })
                    }
                    itemGroup("musicvideos", MusicVideoRows.SHELF, musicVideos.size, musicVideos, shown, { filter = SearchFilter.VIDEOS }, key = { it.row.id }) { _, entry ->
                        MusicVideoRowItem(entry, ui)
                    }
                }
                if (filter == SearchFilter.PHOTOS) itemRowsGroup("photos", "Photos", photoCount, photoRows, photosPaged, shown, { filter = SearchFilter.PHOTOS }) { item ->
                    ItemRow(item, ui, subtitleOf(item), onClick = { ui.playFrom(photosQ, item) })
                }
                if (albumRows != null) itemGroup("albums", "Albums", albumCount, albumRows.items, shown, { filter = SearchFilter.ALBUMS }, key = { it.key }) { _, album ->
                    CardRow(
                        album.title, album.artist + " · " + album.tracks + (if (album.tracks == 1) " song" else " songs"), album.cover?.artModel(), album.title, LibraryItemKind.AUDIO,
                        Modifier.testTag("search-album-${album.routeKey}"),
                    ) { vm.openLibraryDeep(LibraryRoute.Album(album.space, album.routeKey)) }
                }
                if (artistRows != null) itemGroup("artists", "Artists", artistCount, artistRows.items, shown, { filter = SearchFilter.ARTISTS }, key = { it.key }) { _, artist ->
                    val space = artist.cover?.space.orEmpty()
                    CardRow(artist.name, artist.songs.let { if (it == 1) "1 song" else "$it songs" }, artist.cover?.artModel(), artist.name, LibraryItemKind.AUDIO, Modifier.testTag("search-artist-${artist.name}")) {
                        vm.openLibraryDeep(LibraryRoute.Artist(space, artist.name))
                    }
                }
                if (filter == SearchFilter.PLAYLISTS) itemGroup("playlists", "Playlists", playlists.size, playlists, shown, { filter = SearchFilter.PLAYLISTS }, key = { it.id }) { _, c ->
                    CollectionCardRow(c, ui, vm)
                }
            }
            item("online-head", contentType = "head") {
                Text("On YouTube", style = MaterialTheme.typography.heading, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 2.dp).semantics { heading() })
            }
            item("online", contentType = "online") {
                OnlineRow(
                    "Search YouTube for “${query.trim()}”", "Opens the results in the download flow, where you pick what to save",
                    Icons.AutoMirrored.Outlined.OpenInNew, Modifier.testTag(UiTags.SEARCH_ONLINE),
                ) { vm.routeBox(SearchLogic.youtubeSearchLink(query)) }
            }
            // a long group ends with its growing list asking for the next page
            if (albumRows != null && filter == SearchFilter.ALBUMS) item("albums-end") { LaunchedEffect(albumRows.items.size) { if (albumRows.hasMore) albumRows.wantMore = true } }
            if (artistRows != null && filter == SearchFilter.ARTISTS) item("artists-end") { LaunchedEffect(artistRows.items.size) { if (artistRows.hasMore) artistRows.wantMore = true } }
        }
        if (editor.editing) EditBar(vm.prefs, editor)
        }
    }
}

/** A playlist found by a search: its cover and line come from a few members. */
@Composable
private fun CollectionCardRow(c: app.keepfin.LibraryCollection, ui: LibraryUi, vm: StudioViewModel) {
    val cover by rememberItem(ui.browse, c.coverItemId ?: c.itemIds.firstOrNull())
    CardRow(c.name, collectionCardLine(c, c.itemIds.size), cover?.artModel(), c.name, LibraryItemKind.AUDIO, Modifier.testTag("search-playlist-${c.id}")) {
        vm.openLibraryDeep(collectionRoute(c))
    }
}

/** What the overview of Search shows as cards: the first rows of each group and how many there are in all. */
private class SearchCards(
    val ui: LibraryUi,
    val vm: StudioViewModel,
    val videos: List<LibraryItem>,
    val videoCount: Int,
    val musicVideos: List<MusicVideoEntry>,
    val artists: List<ArtistGroup>,
    val artistCount: Int,
    val albums: List<AlbumGroup>,
    val albumCount: Int,
    val playlists: List<LibraryCollection>,
    val photos: List<LibraryItem>,
    val photoCount: Int,
)

private class SongRows(val items: List<LibraryItem>, val count: Int, val style: SectionStyle, val play: (LibraryItem) -> Unit, val playing: String?)

private fun head(name: String, shown: Int, count: Int, filter: SearchFilter, openGroup: (SearchFilter) -> Unit) =
    SectionHead(if (count > shown) ({ openGroup(filter) }) else null, "See all $count", "search-seeall-$name")

/** One group of the overview as a section of the page, by its id in the saved layout. */
private fun searchSection(id: String, c: SearchCards, songs: SongRows, openGroup: (SearchFilter) -> Unit): SectionSpec? = when (id) {
    "songs" -> songs.items.take(GROUP_LIMIT).let { shown ->
        SectionSpec(
            id, "Songs", CardKind.Square, shown.map { item -> itemEntry(item, c.ui) { songs.play(item) } }, head("songs", shown.size, songs.count, SearchFilter.SONGS, openGroup),
            rows = if (shown.isEmpty()) null else ({
                items(shown, key = { "songs-" + it.id }) { item ->
                    if (songs.style == SectionStyle.Compact) CompactRow(item, c.ui, songs.playing == item.id) { songs.play(item) }
                    else ItemRow(item, c.ui, subtitleOf(item), playing = songs.playing == item.id, onClick = { songs.play(item) })
                }
            }),
        )
    }
    "videos" -> SectionSpec(id, "Videos", CardKind.Video, c.videos.map { item -> itemEntry(item, c.ui) { c.vm.play(listOf(item), 0) } }, head(id, c.videos.size, c.videoCount, SearchFilter.VIDEOS, openGroup))
    "artists" -> SectionSpec(id, "Artists", CardKind.Round, c.artists.take(CARD_LIMIT).map { artistEntry(it, c.ui, "search-artist-${it.name}") }, head(id, CARD_LIMIT, c.artistCount, SearchFilter.ARTISTS, openGroup))
    "albums" -> SectionSpec(id, "Albums", CardKind.Square, c.albums.take(CARD_LIMIT).map { albumEntry(it, c.ui, "search-album-${it.routeKey}") }, head(id, CARD_LIMIT, c.albumCount, SearchFilter.ALBUMS, openGroup))
    "playlists" -> SectionSpec(
        id, "Playlists and collections", CardKind.Square, c.playlists.take(CARD_LIMIT).map { collectionSearchEntry(it, c.ui, c.vm) },
        head(id, CARD_LIMIT, c.playlists.size, SearchFilter.PLAYLISTS, openGroup),
    )
    "photos" -> SectionSpec(id, "Photos", CardKind.Photo, c.photos.map { item -> itemEntry(item, c.ui) { c.vm.play(c.photos, c.photos.indexOf(item)) } }, head(id, c.photos.size, c.photoCount, SearchFilter.PHOTOS, openGroup))
    else -> null
}

private fun musicVideoSection(c: SearchCards, openGroup: (SearchFilter) -> Unit) = SectionSpec(
    "musicvideos", MusicVideoRows.SHELF, CardKind.Square, c.musicVideos.take(CARD_LIMIT).map { musicVideoEntry(it, c.ui) },
    head("musicvideos", CARD_LIMIT, c.musicVideos.size, SearchFilter.VIDEOS, openGroup),
)

private fun collectionSearchEntry(c: LibraryCollection, ui: LibraryUi, vm: StudioViewModel) = Entry(
    key = c.id, title = c.name, line = collectionCardLine(c, c.itemIds.size), onClick = { vm.openLibraryDeep(collectionRoute(c)) }, tag = "search-playlist-${c.id}",
    art = { modifier -> CollectionArt(c, ui, modifier) },
) { CollectionSearchCard(c, ui, vm) }

@Composable
private fun CollectionArt(c: LibraryCollection, ui: LibraryUi, modifier: Modifier) {
    val cover by rememberItem(ui.browse, c.coverItemId ?: c.itemIds.firstOrNull())
    ArtTile(cover?.artModel(), c.name, LibraryItemKind.AUDIO, modifier)
}

/** The searches made before, while the field is empty; each can be run again or removed. */
private fun LazyListScope.recentSearches(recent: List<String>, run: (String) -> Unit, forget: (String) -> Unit) {
    if (recent.isEmpty()) return
    item("recent-head", contentType = "head") { SectionHeader("Recent searches") }
    items(recent, key = { "recent-$it" }, contentType = { "recent" }) { word ->
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClickLabel = "Search again") { run(word) }.padding(start = 16.dp, end = 4.dp).testTag("recent-search"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Icon(Icons.Outlined.History, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(word, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            IconButton(onClick = { forget(word) }) { Icon(Icons.Outlined.Close, contentDescription = "Remove $word") }
        }
    }
}

/** The one thing that answers the words best, above the groups. */
@Composable
private fun TopResult(c: SearchCards, songs: List<LibraryItem>, titled: List<LibraryItem>, query: String, play: (LibraryItem) -> Unit) {
    val artist = SearchLogic.best(c.artists, query) { it.name }
    val album = SearchLogic.best(c.albums, query) { it.title }
    val music = c.vm.musicSpaceIds()
    val (titledSongs, titledVideos) = titled.partition { it.kind == LibraryItemKind.AUDIO || it.space in music }
    val song = SearchLogic.best(titledSongs + songs, query) { it.title }
    val video = SearchLogic.best(titledVideos + c.videos, query) { it.title }
    val playlist = SearchLogic.best(c.playlists, query) { it.name }
    val names = listOf(artist?.name, album?.title, song?.title, video?.title, playlist?.name)
    val entry = when (SearchLogic.top(names, query)) {
        0 -> artist?.let { artistEntry(it, c.ui, "top-artist") } to "Artist"
        1 -> album?.let { albumEntry(it, c.ui, "top-album") } to "Album"
        2 -> song?.let { item -> itemEntry(item, c.ui) { play(item) } } to "Song"
        3 -> video?.let { item -> itemEntry(item, c.ui) { c.vm.play(listOf(item), 0) } } to "Video"
        4 -> playlist?.let { collectionSearchEntry(it, c.ui, c.vm) } to "Playlist"
        else -> null to ""
    }
    val found = entry.first ?: return
    androidx.compose.material3.Surface(
        shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).testTag("top-result"),
    ) {
        Row(Modifier.clickable(role = Role.Button, onClick = found.onClick).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            found.art(Modifier.size(72.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("Top result · ${entry.second}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(found.title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                found.line?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
    }
}

/** A playlist found by a search, as a card: its cover and line come from a few members. */
@Composable
private fun CollectionSearchCard(c: LibraryCollection, ui: LibraryUi, vm: StudioViewModel) {
    val cover by rememberItem(ui.browse, c.coverItemId ?: c.itemIds.firstOrNull())
    MediaCard(
        CardKind.Square, c.name, collectionCardLine(c, c.itemIds.size), CardActions({ vm.openLibraryDeep(collectionRoute(c)) }), Modifier.testTag("search-playlist-${c.id}"),
    ) { ArtTile(cover?.artModel(), c.name, LibraryItemKind.AUDIO, Modifier.fillMaxSize(), iconSize = 36.dp) }
}

/** A group of item rows: the first [shown] rows of the overview, or a Paging list when the group has the page to itself. */
private fun LazyListScope.itemRowsGroup(
    name: String, title: String, count: Int, rows: List<LibraryItem>, paged: LazyPagingItems<LibraryItem>?, shown: Int, seeAll: () -> Unit, row: @Composable (LibraryItem) -> Unit,
) {
    if (count == 0) return
    item("h-$name", contentType = "head") {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f).semantics { heading() })
            if (count > shown) RowTextAction("See all $count", seeAll, Modifier.testTag("search-seeall-$name"))
        }
    }
    if (paged != null) items(paged.itemCount, key = paged.itemKey { "$name-" + it.id }, contentType = paged.itemContentType { name }) { index -> paged[index]?.let { row(it) } }
    else items(rows, key = { "$name-" + it.id }, contentType = { name }) { row(it) }
}

private fun <T> LazyListScope.itemGroup(
    name: String, title: String, count: Int, list: List<T>, shown: Int, seeAll: () -> Unit, key: ((T) -> Any)? = null, row: @Composable (Int, T) -> Unit,
) {
    if (list.isEmpty() && count == 0) return
    item("h-$name", contentType = "head") {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f).semantics { heading() })
            if (count > shown) RowTextAction("See all $count", seeAll, Modifier.testTag("search-seeall-$name"))
        }
    }
    itemsIndexed(list, key = { index, it -> "$name-" + (key?.invoke(it) ?: (it as? LibraryItem)?.id ?: index) }, contentType = { _, _ -> name }) { index, it -> row(index, it) }
}
@Composable
private fun CardRow(title: String, subtitle: String, model: Any?, seed: String, kind: LibraryItemKind, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtTile(model, seed, kind, Modifier.size(44.dp), MaterialTheme.shapes.small)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun OnlineRow(title: String, body: String, icon: androidx.compose.ui.graphics.vector.ImageVector, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 64.dp).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(body, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
