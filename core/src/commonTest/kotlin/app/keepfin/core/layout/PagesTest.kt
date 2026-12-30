package app.keepfin.core.layout

import app.keepfin.core.theme.Corners
import app.keepfin.core.theme.Mode
import app.keepfin.core.theme.ThemePrefs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PagesTest {
    private val songs = Pages.defaults(Page.Songs, phone = false)

    @Test
    fun everyPageStartsLockedAndFinished() {
        for (phone in listOf(false, true)) for (page in Page.entries) {
            val state = Pages.read(page, phone, null)
            assertTrue(state.locked && state.isDefault, page.wire)
            assertEquals(state, Pages.read(page, phone, Pages.write(state)), page.wire)
            assertTrue(state.list != null || state.layout.sections.isNotEmpty(), "${page.wire} shows something")
            state.list?.let { assertTrue(it.style in Lists.styles(page, phone)) }
            assertTrue(Pages.write(state).length < 2048)
        }
    }

    @Test
    fun aPhoneHasNoTable() {
        for (page in Page.entries) assertFalse(ListStyle.Table in Lists.styles(page, phone = true))
        assertEquals(ListStyle.List, Pages.read(Page.Songs, true, "{\"list\":{\"style\":\"table\"}}").list?.style)
    }

    @Test
    fun choicesAPageDoesNotHaveFallBack() {
        val odd = "{\"locked\":false,\"list\":{\"style\":\"wall\",\"size\":\"xxl\",\"sort\":\"mood\",\"columns\":[\"artist\",\"nope\",\"artist\",\"channel\"],\"header\":\"loud\"}}"
        val state = Pages.read(Page.Songs, false, odd)
        assertFalse(state.locked)
        assertEquals(songs.list?.copy(columns = listOf(Column.Artist)), state.list)
        assertEquals(songs, Pages.read(Page.Songs, false, "not json"))
        // no columns is a choice, not a mistake
        assertEquals(emptyList(), Pages.read(Page.Songs, false, "{\"list\":{\"columns\":[]}}").list?.columns)
    }

    @Test
    fun columnsGiveWayWhenThereIsNoRoomAndTheLengthStays() {
        val columns = listOf(Column.Album, Column.Added, Column.Plays, Column.Length)
        assertEquals(columns, Lists.fitting(columns, 2000.0))
        assertEquals(listOf(Column.Length), Lists.fitting(columns, 300.0))
        assertEquals(listOf(Column.Album, Column.Length), Lists.fitting(columns, 420.0))
        assertEquals(emptyList(), Lists.fitting(columns, 210.0))
    }

    @Test
    fun columnsGoOnOffAndSideways() {
        val list = songs.list!!
        assertEquals(listOf(Column.Artist) + list.columns, Lists.toggleColumn(Page.Songs, list, Column.Artist).columns)
        assertFalse(Column.Plays in Lists.toggleColumn(Page.Songs, list, Column.Plays).columns)
        assertEquals(list, Lists.toggleColumn(Page.Songs, list, Column.Channel))
        assertEquals(listOf(Column.Added, Column.Album), Lists.moveColumn(list, Column.Album, 1).columns.take(2))
        assertEquals(list, Lists.moveColumn(list, Column.Album, -1))
    }

    @Test
    fun aLookChangesTheWholeAppAndIsRecognised() {
        for (phone in listOf(false, true)) for (look in Look.entries) {
            val pages = Looks.pages(look, phone)
            assertEquals(Page.entries.toList(), pages.map { it.page })
            assertEquals(look, Looks.of(pages, phone))
            // unlocking is not a change; moving something is
            assertEquals(look, Looks.of(pages.map { it.copy(locked = false) }, phone))
            for (state in pages) assertEquals(state, Pages.read(state.page, phone, Pages.write(state)), "${look.wire} ${state.page.wire}")
        }
        val changed = Looks.pages(Look.Music, false).map { if (it.page == Page.Home) it.copy(layout = PageLayouts.toggle(it.layout, "mixes")) else it }
        assertNull(Looks.of(changed, false))
    }

    @Test
    fun aLookTravelsAsOneLineOfText() {
        val theme = ThemePrefs.write(ThemePrefs(mode = Mode.Dark, dark = "dusk", accent = "#e07a2f", corners = Corners.Round))
        val cards = LayoutJson.writeCardPrefs(CardPrefs(1.1, CardText.Title))
        val pages = Looks.pages(Look.Video, false).map { if (it.page == Page.Home) it.copy(layout = PageLayouts.add(it.layout, "playlist:private")) else it }
        val code = LookCode.write(theme, cards, pages)
        assertTrue(code.startsWith("KF1-") && code.all { it > ' ' && it < 127.toChar() })
        val back = assertNotNull(LookCode.read("  ${code.chunked(60).joinToString("\n")} ", false))
        assertEquals(ThemePrefs.read(theme), ThemePrefs.read(back.theme))
        assertEquals(CardPrefs(1.1, CardText.Title), LayoutJson.readCardPrefs(back.cards))
        // the person's own playlist does not travel
        assertEquals(Looks.pages(Look.Video, false), back.pages)
        // on a phone the same code gives what a phone can show
        assertTrue(assertNotNull(LookCode.read(code, true)).pages.all { it.list?.style != ListStyle.Table })
        for (bad in listOf(null, "", "hello", "KF1-", "KF1-%%%", "KF1-AAAA", code.dropLast(9))) assertNull(LookCode.read(bad, false), "$bad")
    }

    @Test
    fun themeChoicesAreMadeWhole() {
        assertEquals(ThemePrefs(), ThemePrefs.read(null))
        assertEquals(ThemePrefs(), ThemePrefs.read("{\"mode\":\"neon\",\"dark\":\"cream\",\"light\":\"ink\",\"accent\":\"javascript:1\",\"corners\":7}"))
        val chosen = ThemePrefs(Mode.Light, "pine", "mist", "teal", true)
        assertEquals(chosen, ThemePrefs.read(ThemePrefs.write(chosen)))
        assertEquals("mist", chosen.preset(systemDark = true).id)
        assertTrue(chosen.preset(systemDark = true).contrast)
        assertEquals("pine", chosen.copy(mode = Mode.System, contrast = false).preset(systemDark = true).id)
    }
}
