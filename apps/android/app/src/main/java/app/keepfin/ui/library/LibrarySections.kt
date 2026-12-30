package app.keepfin.ui.library

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import app.keepfin.DeviceMusicState
import app.keepfin.LibraryCollection
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.Space
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.SectionStyle
import app.keepfin.ui.media.Entry
import app.keepfin.ui.media.SectionSpec
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Icon
import app.keepfin.core.layout.CardKind
import app.keepfin.ui.UiTags
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.MediaCard
import app.keepfin.ui.media.SectionHead
import app.keepfin.ui.media.cardKindOf

/** Everything Library home's sections draw, read once per frame by [HomeScreen]. */
internal class LibraryContent(
    val ui: LibraryUi,
    val spaces: List<Space>,
    val shelves: LibraryShelves,
    /** The "3 new" on the Collections header. */
    val news: Int,
    val hasMusicSpace: Boolean,
    /** Where "Music on this phone" stands: its card shows under the spaces until it is on. */
    val device: DeviceMusicState = DeviceMusicState.Ready(0),
)

/** One of Library home's sections by its id: its name, what it holds and where See all leads. Null for an id the page does not know. */
internal fun librarySection(c: LibraryContent, id: String, style: SectionStyle): SectionSpec? {
    val ui = c.ui
    val shelves = c.shelves
    val covers = shelves.coverById
    fun head(shown: Boolean, tag: String = "see-all-$id", badge: String? = null, modifier: Modifier = Modifier) =
        SectionHead(seeAllOf(Page.Library, id)?.takeIf { shown }?.let { to -> { ui.vm.goTo(to) } }, seeAllTag = tag, badge = badge, modifier = modifier)
    fun items(title: String, list: List<LibraryItem>) = SectionSpec(
        id, title, list.firstOrNull()?.let(::cardKindOf) ?: CardKind.Square,
        list.map { item -> itemEntry(item, ui) { ui.vm.play(list, list.indexOf(item)) } }, head(list.isNotEmpty()),
    )
    fun collections(title: String, list: List<LibraryCollection>, head: SectionHead, extra: (@Composable () -> Unit)? = null) = SectionSpec(
        id, title, CardKind.Square, list.map { collectionEntry(it, covers[it.coverItemId ?: it.itemIds.firstOrNull()], ui) }, head, extra,
    )
    return when (id) {
        "spaces" -> {
            val offer = c.device is DeviceMusicState.Off || c.device is DeviceMusicState.NeedsPermission
            val edit = SectionHead({ ui.vm.openLibraryRoot(LibraryRoute.Manage) }, "Edit", UiTags.LIB_SPACES_EDIT)
            if (style == SectionStyle.List) SectionSpec(id, "Spaces", CardKind.Square, c.spaces.map { spaceEntry(it, ui) }, edit, extra = if (offer) ({ DeviceMusicCard(ui.vm) }) else null)
            else SectionSpec(id, "Spaces", head = edit, whole = { Column { SpacesGrid(ui, c.spaces); if (offer) DeviceMusicCard(ui.vm) } })
        }
        "playlists" -> collections("Playlists", shelves.playlists, head(true), if (c.hasMusicSpace) ({ NewPlaylistCard(ui) }) else null)
        "albums" -> SectionSpec(id, "Albums", CardKind.Square, shelves.albums.map { albumEntry(it, ui) }, head(shelves.albums.isNotEmpty()))
        "artists" -> SectionSpec(id, "Artists", CardKind.Round, shelves.artists.map { artistEntry(it, ui) }, head(shelves.artists.isNotEmpty()))
        "videos" -> items("Videos", shelves.videos)
        "photos" -> items("Photos", shelves.photos)
        "collections" -> collections(
            "Collections", shelves.collections,
            head(shelves.collections.isNotEmpty(), badge = c.news.takeIf { it > 0 }?.let { "$it new" }, modifier = Modifier.testTag(UiTags.LIB_SHELF_COLLECTIONS)),
        )
        else -> null
    }
}

private fun spaceEntry(space: Space, ui: LibraryUi) = Entry(
    key = space.id, title = space.name, line = null, onClick = { ui.vm.openLibraryRoot(LibraryRoute.Space(space.id)) }, tag = UiTags.spaceCard(space.id),
    art = { Box(it.background(MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.shapes.small), contentAlignment = Alignment.Center) { Icon(space.icon(), contentDescription = null) } },
) {}

/** The card that ends the playlists: starts a new one. */
@Composable
private fun NewPlaylistCard(ui: LibraryUi) {
    MediaCard(
        CardKind.Square, "New playlist", "Name it, add items", CardActions({ ui.sheet(LibrarySheet.NewPlaylist(emptyList())) }), Modifier.testTag("playlist-create"),
    ) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.secondaryContainer), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Add, contentDescription = null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
        }
    }
}
