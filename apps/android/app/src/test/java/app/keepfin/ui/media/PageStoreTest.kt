package app.keepfin.ui.media

import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.PageLayouts
import app.keepfin.core.layout.SectionStyle
import app.keepfin.core.layout.SortKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private class MapSaves(val map: MutableMap<String, Any> = mutableMapOf()) : PageSaves {
    override fun all(): Map<String, *> = map
    override fun string(key: String) = map[key] as? String
    override fun put(key: String, value: String?) { if (value == null) map.remove(key) else map[key] = value }
}

class PageStoreTest {
    private fun PageStore.hideFirst(page: Page) = edit(page) { it.copy(layout = PageLayouts.toggle(it.layout, it.layout.sections.first().id)) }

    @Test fun aLockedPageIgnoresEditsButStillSorts() {
        val store = PageStore(MapSaves())
        assertTrue(store.state(Page.Home).locked)
        val before = store.state(Page.Home)
        store.hideFirst(Page.Home)
        assertEquals(before, store.state(Page.Home))
        store.edit(Page.Songs) { it.copy(list = it.list!!.copy(style = ListStyle.Grid)) }
        assertEquals(ListStyle.List, store.state(Page.Songs).list!!.style)
        store.sort(Page.Songs, sort = SortKey.Added, reverse = true)
        assertEquals(SortKey.Added, store.state(Page.Songs).list!!.sort)
        assertTrue(store.state(Page.Songs).list!!.reverse)
    }

    @Test fun undoAndRedoWalkTheStepsAndLockingEndsThem() {
        val saves = MapSaves()
        val store = PageStore(saves)
        store.setLocked(Page.Home, locked = false)
        val first = store.state(Page.Home)
        store.hideFirst(Page.Home)
        val hidden = store.state(Page.Home)
        store.undo(Page.Home)
        assertEquals(first, store.state(Page.Home))
        assertTrue(store.canRedo(Page.Home))
        store.redo(Page.Home)
        assertEquals(hidden, store.state(Page.Home))
        assertTrue(store.canUndo(Page.Home))
        store.setLocked(Page.Home, locked = true)
        assertFalse(store.canUndo(Page.Home))
        // what was saved reads back
        assertEquals(store.state(Page.Home), PageStore(saves).state(Page.Home))
    }

    @Test fun aSpaceFollowsItsKindUntilItHasChoicesOfItsOwn() {
        val store = PageStore(MapSaves())
        store.sort(Page.Songs, sort = SortKey.Plays)
        assertEquals(SortKey.Plays, store.state(Page.Songs, "music").list!!.sort)
        store.sort(Page.Songs, "music", sort = SortKey.Size)
        assertEquals(SortKey.Size, store.state(Page.Songs, "music").list!!.sort)
        assertEquals(SortKey.Plays, store.state(Page.Songs).list!!.sort)
        assertEquals(SortKey.Plays, store.state(Page.Songs, "other").list!!.sort)
    }

    @Test fun allPagesMeansThePagesOfSingleSpacesToo() {
        val saves = MapSaves()
        val store = PageStore(saves)
        store.setLocked(Page.Songs, "music", false)
        store.edit(Page.Songs, "music") { it.copy(list = it.list!!.copy(style = ListStyle.Grid)) }
        assertTrue(store.canReset(Page.Songs, "music"))
        assertFalse(store.canReset(Page.Songs, "other"))
        store.lockAll()
        assertTrue(store.state(Page.Songs, "music").locked)
        // also after a restart, when nothing was looked at yet
        val undo = PageStore(saves).run { resetAll().also { assertEquals(ListStyle.List, state(Page.Songs, "music").list!!.style) } }
        assertEquals(ListStyle.List, PageStore(saves).state(Page.Songs, "music").list!!.style)
        undo()
        assertEquals(ListStyle.Grid, PageStore(saves).state(Page.Songs, "music").list!!.style)
    }

    @Test fun theEarlierChoicesMoveOverOnce() {
        val saves = MapSaves(
            mutableMapOf(
                "homeLayout" to """{"page":"home","sections":[{"id":"photos","visible":false,"style":"grid"}]}""",
                "libraryGrid" to true, "grid:music:SONGS" to true, "sort:music" to "MOST_PLAYED", "compact:videos" to false, "grid:videos" to false,
            ),
        )
        val store = PageStore(saves)
        val photos = store.state(Page.Home).layout.sections.first { it.id == "photos" }
        assertFalse(photos.visible)
        assertEquals(SectionStyle.Grid, photos.style)
        assertEquals(ListStyle.Grid, store.state(Page.Downloads).list!!.style)
        assertEquals(ListStyle.Grid, store.state(Page.Songs, "music").list!!.style)
        assertEquals(SortKey.Plays, store.state(Page.Songs, "music").list!!.sort)
        assertEquals(ListStyle.List, store.state(Page.Files, "videos").list!!.style)
        assertEquals(ItemSize.Large, store.state(Page.Files, "videos").list!!.size)
        // once only: a later change is not overwritten by the old keys
        store.sort(Page.Songs, "music", sort = SortKey.Title)
        assertEquals(SortKey.Title, PageStore(saves).state(Page.Songs, "music").list!!.sort)
    }

    @Test fun aLookKeepsEachPagesLock() {
        val store = PageStore(MapSaves())
        store.setLocked(Page.Songs, locked = false)
        store.setAll(app.keepfin.core.layout.Looks.pages(app.keepfin.core.layout.Look.Compact, true))
        assertFalse(store.state(Page.Songs).locked)
        assertTrue(store.state(Page.Albums).locked)
        assertEquals(ListStyle.Compact, store.state(Page.Songs).list!!.style)
    }
}
