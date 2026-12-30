package app.keepfin.ui.library

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import app.keepfin.AlbumGroup
import app.keepfin.ArtistGroup
import app.keepfin.CollectionKind
import app.keepfin.LibraryCollection
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.core.layout.CardKind
import app.keepfin.ui.UiTags
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.Entry
import app.keepfin.ui.media.ItemCard
import app.keepfin.ui.media.MediaCard

// What the sections of a page hold, each drawable as a card or as a row with its picture.

internal fun itemEntry(item: LibraryItem, ui: LibraryUi, overlay: (@Composable BoxScope.() -> Unit)? = null, onClick: () -> Unit) = Entry(
    key = item.id, title = item.title, line = subtitleOf(item), onClick = onClick, onLongClick = { ui.sheet(LibrarySheet.Actions(item)) },
    tag = UiTags.libItem(item.id), art = { ItemArt(item, it, MaterialTheme.shapes.small) },
) { ItemCard(item, ui, overlay = overlay, onClick = onClick) }

internal fun albumEntry(album: AlbumGroup, ui: LibraryUi, tag: String = UiTags.album(album.routeKey)): Entry {
    val open = { ui.vm.openLibraryDeep(LibraryRoute.Album(album.space, album.routeKey)) }
    return Entry(
        key = album.key, title = album.title, line = listOfNotNull(album.artist, album.year?.toString()).joinToString(" · "), onClick = open, tag = tag,
        art = { ArtTile(album.cover?.artModel(), album.title, LibraryItemKind.AUDIO, it) },
    ) { AlbumCard(album, Modifier.testTag(tag), open) }
}

internal fun artistEntry(artist: ArtistGroup, ui: LibraryUi, tag: String = "artist-card-${artist.name}"): Entry {
    val open = { ui.vm.openLibraryDeep(LibraryRoute.Artist(artist.cover?.space.orEmpty(), artist.name)) }
    return Entry(
        key = artist.key, title = artist.name, line = if (artist.songs == 1) "1 song" else "${artist.songs} songs", onClick = open, tag = tag,
        art = { ArtTile(artist.cover?.artModel(), artist.name, LibraryItemKind.AUDIO, it.clip(CircleShape), CircleShape) },
    ) { ArtistCard(artist, Modifier.testTag(tag), open) }
}

/** A playlist or downloaded collection; a long press on a downloaded one offers moving or copying it to a space. */
internal fun collectionEntry(c: LibraryCollection, cover: LibraryItem?, ui: LibraryUi, tag: String = UiTags.collectionRow(c.id)): Entry {
    val open = { ui.vm.openLibraryDeep(collectionRoute(c)) }
    return Entry(
        key = c.id, title = c.name, line = collectionCardLine(c, c.itemIds.size), onClick = open, tag = tag,
        art = { ArtTile(cover?.artModel(), c.name, LibraryItemKind.AUDIO, it) },
    ) { CollectionCard(c, cover, ui, tag, open) }
}

@Composable
private fun CollectionCard(c: LibraryCollection, cover: LibraryItem?, ui: LibraryUi, tag: String, open: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        MediaCard(
            CardKind.Square, c.name, collectionCardLine(c, c.itemIds.size),
            CardActions(open, onLongClick = if (c.kind != CollectionKind.OWN) ({ menu = true }) else null, longClickLabel = "Move or copy to a space"),
            Modifier.testTag(tag),
        ) { ArtTile(cover?.artModel(), c.name, LibraryItemKind.AUDIO, Modifier.fillMaxSize(), iconSize = 36.dp) }
        if (menu) DropdownMenu(true, { menu = false }) { CollectionSpaceItems(c, ui) { menu = false } }
    }
}

internal fun musicVideoEntry(entry: MusicVideoEntry, ui: LibraryUi) = Entry(
    key = entry.row.id, title = entry.row.title, line = entry.row.artist, onClick = { ui.vm.playMusicVideo(entry.item.id) },
    art = { ArtTile(entry.item.artModel(), entry.row.title, LibraryItemKind.AUDIO, it) },
) { MusicVideoCard(entry, ui) }
