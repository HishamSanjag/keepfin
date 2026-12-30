package app.keepfin.ui.media

import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.MemoryBrowse
import app.keepfin.PageDirection
import app.keepfin.core.layout.SortKey
import app.keepfin.ui.library.orderOf
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Test

/** A jump reopens the paged list at a letter's key: the first row there is the first of that letter. */
class JumpPagingTest {
    private val items = listOf("Alpha", "Ant", "Beta", "Bravo", "Cargo", "9 to 5").mapIndexed { i, name ->
        LibraryItem(
            id = "id$i", space = "music", uri = "u$i", folder = "", kind = LibraryItemKind.AUDIO, title = name, artist = name, album = name,
            size = 1, modifiedAt = 0, addedAt = i.toLong(),
        )
    }
    private val browse = MemoryBrowse({ items }, MutableStateFlow(0L))

    private fun firstAt(sort: SortKey, reverse: Boolean, letter: String): String? {
        val query = ItemQuery(order = orderOf(sort), reverse = reverse)
        val key = JumpPlaces.letters(sort, reverse).first { it.label == letter }.key
        return browse.page(query, PageDirection.AT, key, 2).items.firstOrNull()?.title
    }

    @Test fun aLetterOpensTheListAtItsFirstWord() {
        for (sort in listOf(SortKey.Title, SortKey.Artist, SortKey.Album)) {
            assertEquals("Beta", firstAt(sort, false, "B"))
            assertEquals("9 to 5", firstAt(sort, false, "#"))
            // turned around, a letter starts at its last word
            assertEquals("Bravo", firstAt(sort, true, "B"))
            assertEquals("Ant", firstAt(sort, true, "A"))
        }
        assertEquals(listOf("Cargo", "Bravo"), browse.top(ItemQuery(order = ItemOrder.TITLE, reverse = true), 2).map { it.title })
    }
}
