package app.keepfin.ui.library

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.isDisplayed
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.test.espresso.Espresso
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.ui.Destination
import app.keepfin.ui.Harness
import app.keepfin.ui.StartPage
import app.keepfin.ui.StudioApp
import app.keepfin.ui.StudioEngine
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.LocalStudioImageLoader
import app.keepfin.ui.preview.FakeLibrary.FakeSnapshot
import app.keepfin.ui.waitForTag
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Where a person is in the Library stays theirs: Back closes one thing at a time, and a list is where it was left. */
@RunWith(AndroidJUnit4::class)
class ListPlaceUiTest {
    @get:Rule val rule = createComposeRule()

    @Before fun clean() { StudioEngine.override = null }
    @After fun tearDown() { StudioEngine.override = null }

    /** Ten songs for each letter from A to M. */
    private fun longLibrary() = FakeSnapshot(
        ('A'..'M').flatMap { letter -> (0..9).map { "$letter song $it" } }.mapIndexed { index, title ->
            val id = "content://media/external/audio/media/${5_000 + index}"
            LibraryItem(id = id, uri = id, space = "music", folder = "", kind = LibraryItemKind.AUDIO, title = title, artist = "Mira Halden", duration = 200.0, size = 1, modifiedAt = 1, addedAt = 1L + index)
        },
    )

    private fun library(): Harness = Harness("library").also { h ->
        h.prefs.chooseStartPage(StartPage.LIBRARY)
        h.engine.fakeLibrary.setSnapshot(longLibrary())
        h.vm.navigate(Destination.LIBRARY)
    }

    private fun jumpTo(letter: Char) {
        rule.onNodeWithTag("place-songs").performClick()
        rule.waitForTag("jump-strip")
        jump(letter)
        waitForSong("$letter song 0")
    }

    /** The strip has # and then A to Z. */
    private fun jump(letter: Char) = rule.onNodeWithTag("jump-strip").performTouchInput { click(Offset(centerX, height * (letter - 'A' + 1.5f) / 27)) }

    private fun waitForSong(title: String) = rule.waitUntil(10_000) { rule.onNodeWithText(title).isDisplayed() }

    @Test fun backClosesTheOpenPageBeforeTheApp() {
        val h = library()
        h.show(rule)
        rule.waitForTag("library-places")
        rule.runOnIdle { h.vm.openLibraryDetail(LibraryRoute.Space("music")) }
        rule.waitUntil(5_000) { h.vm.libraryRoute is LibraryRoute.Space }
        Espresso.pressBack()
        rule.waitUntil(5_000) { h.vm.libraryRoute !is LibraryRoute.Space }
        rule.onNodeWithTag("library-places").assertIsDisplayed()
    }

    @Test fun aJumpedListIsWhereItWasAfterAnotherTabAndAfterARotation() {
        val h = library()
        val restore = StateRestorationTester(rule)
        restore.setContent { CompositionLocalProvider(LocalStudioImageLoader provides h.loader) { StudioApp(h.vm) } }
        rule.waitForTag("library-places")
        jumpTo('H')
        rule.onNodeWithTag(UiTags.nav(Destination.HOME)).performClick()
        rule.waitForTag(UiTags.HOME_SCREEN)
        rule.onNodeWithTag(UiTags.nav(Destination.LIBRARY)).performClick()
        waitForSong("H song 0")
        restore.emulateSavedInstanceStateRestore()
        waitForSong("H song 0")
    }

    @Test fun aJumpNearTheEndShowsTheEnd() {
        val h = library()
        h.show(rule)
        rule.waitForTag("library-places")
        jumpTo('M')
        waitForSong("M song 9")
        // no song starts with Z: the end of the list is as near as it gets
        jump('Z')
        waitForSong("M song 9")
    }

    @Test fun goingToTheTopOfOneTabLeavesTheOthers() {
        val h = library()
        h.show(rule)
        rule.waitForTag("library-places")
        jumpTo('H')
        rule.onNodeWithTag(UiTags.nav(Destination.HOME)).performClick()
        rule.waitForTag(UiTags.HOME_SCREEN)
        rule.onNodeWithTag(UiTags.nav(Destination.HOME)).performClick()
        rule.onNodeWithTag(UiTags.nav(Destination.LIBRARY)).performClick()
        waitForSong("H song 0")
    }
}
