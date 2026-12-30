package app.keepfin.ui.search

import app.keepfin.ItemQuery
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.MemoryBrowse
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SearchLogicTest {
    @Test fun anExactTitleBeatsANewerOneThatOnlyStartsWithIt() {
        assertEquals("Love", SearchLogic.best(listOf("Love remix", "Love"), "love") { it })
    }

    @Test fun equallyCloseCandidatesKeepTheirOrder() {
        assertEquals("Love me", SearchLogic.best(listOf("Love me", "Love you"), "love") { it })
        assertNull(SearchLogic.best(emptyList<String>(), "love") { it })
    }

    @Test fun anOldSongWithTheVeryTitleIsFoundBehindNewerOnes() {
        fun song(title: String, added: Long) = LibraryItem(title, "music", "u$title", "", LibraryItemKind.AUDIO, title, artist = "Mira", size = 1, modifiedAt = 0, addedAt = added)
        val songs = listOf(song("Love", 1)) + (1..9).map { song("Love remix $it", 10L + it) } + song("A love song", 30)
        val browse = MemoryBrowse({ songs }, MutableStateFlow(0L), { emptyList() }, { setOf("music") })
        assertEquals(listOf("Love"), SearchLogic.titled(browse, ItemQuery(text = "love", songs = true), " Love ").map { it.title })
    }
}
