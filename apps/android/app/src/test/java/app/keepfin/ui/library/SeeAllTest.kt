package app.keepfin.ui.library

import app.keepfin.core.layout.Page
import app.keepfin.core.layout.PageLayouts
import app.keepfin.ui.search.SearchLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class SeeAllTest {
    /** Sections that are whole where they are, or whose things open one by one. */
    private val without = setOf("jump-back-in", "mixes", "new-releases")

    @Test fun everySectionOfHomeAndTheLibraryHasAPlaceForSeeAll() {
        for (page in listOf(Page.Home, Page.Library)) for (section in PageLayouts.defaults(page).sections) {
            if (section.id in without) assertNull(section.id, seeAllOf(page, section.id))
            else assertNotNull("${page.wire}:${section.id}", seeAllOf(page, section.id))
        }
        assertEquals(SeeAll.Place(LibraryPlace.Videos), seeAllOf(Page.Home, "added-videos"))
        assertEquals(SeeAll.Place(LibraryPlace.Songs), seeAllOf(Page.Home, "added-music"))
        assertEquals(SeeAll.Place(LibraryPlace.Photos), seeAllOf(Page.Home, "photos"))
        assertEquals(SeeAll.Place(LibraryPlace.Playlists, PlaylistKinds.Downloaded), seeAllOf(Page.Library, "collections"))
    }

    @Test fun everyOwnSectionHasAPlaceToo() {
        for (id in listOf("playlist:p", "collection:c", "space:s", "smart:recently-added", "smart:favorites")) assertNotNull(id, seeAllOf(Page.Home, id))
    }

    @Test fun theTopResultPrefersTheCloserName() {
        assertEquals(1, SearchLogic.top(listOf("Blue Monday band", "Blue", "Blue sky"), "blue"))
        assertEquals(0, SearchLogic.top(listOf("Blue", "Blue"), "blue"))
        assertEquals(1, SearchLogic.top(listOf(null, "Something"), "blue"))
        assertEquals(-1, SearchLogic.top(listOf(null, null), "blue"))
    }
}
