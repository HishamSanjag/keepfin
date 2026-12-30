package app.keepfin.ui.library

import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.core.layout.SortKey
import org.junit.Assert.assertEquals
import org.junit.Test

class GroupSortTest {
    private fun song(id: String, artist: String, track: Int) = LibraryItem(
        id, "music", "u$id", "", LibraryItemKind.AUDIO, id, artist = artist, album = "Greatest Hits", track = track, size = 1, modifiedAt = 0, addedAt = 0,
    )

    @Test fun aCompilationKeepsItsTrackOrder() {
        val songs = listOf(song("three", "Alpha", 3), song("one", "Gamma", 1), song("two", "Beta", 2)).map { it.copy(albumArtist = "Various Artists") }
        assertEquals(listOf("one", "two", "three"), GroupSort.items(songs, SortKey.Album, false).map { it.id })
    }

    @Test fun albumsOfOneTitleStayApartByArtist() {
        val songs = listOf(song("b2", "Beta", 2), song("a1", "Alpha", 1), song("b1", "Beta", 1), song("a2", "Alpha", 2))
        assertEquals(listOf("a1", "a2", "b1", "b2"), GroupSort.items(songs, SortKey.Album, false).map { it.id })
    }
}
