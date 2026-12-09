package app.keepfin.ui

import android.graphics.Bitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.test.espresso.Espresso
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.allItems
import app.keepfin.ui.player.PlayerProbe
import app.keepfin.ui.player.VIDEO_SURFACE_TAG
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** The phone's video modes: Full, the Mini bar above the navigation, picture-in-picture; one video and one surface at all times. */
@RunWith(AndroidJUnit4::class)
class VideoMiniUiTest {
    @get:Rule val rule = createComposeRule()

    @Before fun setUp() { StudioEngine.override = null }
    @After fun tearDown() { StudioEngine.override = null }

    private val mini = "video-mini"
    private fun video(h: Harness, n: Int): LibraryItem = h.engine.fakeLibrary.allItems().first { it.id.endsWith("/video/media/$n") }
    private fun surfaces() = rule.onAllNodesWithTag(VIDEO_SURFACE_TAG, useUnmergedTree = true).fetchSemanticsNodes().size

    private fun openVideo(h: Harness, n: Int = 204) {
        h.vm.navigate(Destination.LIBRARY)
        h.show(rule)
        rule.runOnIdle { h.vm.playVideo(video(h, n), startOver = true) }
        rule.waitForTag(UiTags.VIDEO_PLAYER)
        rule.waitForTag(UiTags.VIDEO_MORE)
    }

    private fun toMini(h: Harness) {
        Espresso.pressBack()
        rule.waitForTag(mini)
        rule.waitUntil(5_000) { !rule.exists(UiTags.VIDEO_PLAYER) }
    }

    @Test fun backFromFullPutsTheVideoInTheMiniBarAndItStaysOnEveryTab() {
        val h = Harness("library")
        openVideo(h)
        assertEquals(1, surfaces())
        toMini(h)
        // still the same video, still open: one surface, in the bar
        assertEquals(1, surfaces())
        assertTrue(rule.exists("$mini-progress"))
        rule.runOnIdle { assertTrue(h.vm.video != null) }
        for (tab in listOf(Destination.HOME, Destination.DOWNLOADS, Destination.LIBRARY)) {
            rule.runOnIdle { h.vm.navigate(tab) }
            rule.waitForIdle()
            assertTrue("bar on $tab", rule.exists(mini))
        }
    }

    @Test fun tappingTheBarOpensFullAndCloseStopsIt() {
        val h = Harness("library")
        openVideo(h)
        toMini(h)
        rule.onNodeWithTag("$mini-open").performClick()
        rule.waitForTag(UiTags.VIDEO_PLAYER)
        assertFalse(rule.exists(mini))
        assertEquals(1, surfaces())
        toMini(h)
        rule.onNodeWithTag("$mini-close").performClick()
        rule.waitUntil(5_000) { !rule.exists(mini) }
        assertFalse(rule.exists(UiTags.VIDEO_PLAYER))
        assertEquals(0, surfaces())
        rule.runOnIdle { assertEquals(null, h.vm.video) }
    }

    @Test fun draggingTheBarUpOpensFull() {
        val h = Harness("library")
        openVideo(h)
        toMini(h)
        rule.onNodeWithTag("$mini-open").performTouchInput { swipeUp(startY = centerY, endY = centerY - 300f) }
        rule.waitForTag(UiTags.VIDEO_PLAYER)
        assertFalse(rule.exists(mini))
    }

    @Test fun theOwnersStepsLeaveExactlyOnePlayerVisible() {
        val h = Harness("library")
        val item = video(h, 204)
        openVideo(h)
        // picture-in-picture from Full, back to the tab: the same mode, one surface
        rule.runOnIdle { h.vm.setVideoPip(true) }
        rule.waitForIdle(); assertEquals(1, surfaces()); assertFalse(rule.exists(mini))
        rule.runOnIdle { h.vm.setVideoPip(false) }
        rule.waitForTag(UiTags.VIDEO_PLAYER); assertEquals(1, surfaces())
        // back leaves the video in the bar; the window opens from there and returns to the bar
        toMini(h)
        rule.runOnIdle { h.vm.setVideoPip(true) }
        rule.waitForTag(UiTags.VIDEO_PLAYER); assertEquals(1, surfaces())
        rule.runOnIdle { h.vm.setVideoPip(false) }
        rule.waitForTag(mini); assertEquals(1, surfaces())
        // a window that was closed leaves the video waiting in the bar
        rule.runOnIdle { h.vm.setVideoPip(true) }
        rule.waitForTag(UiTags.VIDEO_PLAYER)
        rule.runOnIdle { h.vm.setVideoPip(false, dismissed = true) }
        rule.waitForTag(mini); assertEquals(1, surfaces())
        // opening the same video again replaces it in the same player: Full, one surface, one queue entry
        rule.runOnIdle { h.vm.playVideo(item) }
        rule.waitForTag(UiTags.VIDEO_PLAYER)
        assertFalse(rule.exists(mini)); assertEquals(1, surfaces())
        rule.runOnIdle { assertEquals(1, h.vm.player.ui.value.queue.size) }
    }

    @Test fun aSongTakingThePlayerLeavesTheVideoWaitingInTheBar() {
        val h = Harness("library")
        openVideo(h)
        toMini(h)
        val song = h.engine.fakeLibrary.allItems().first { it.kind == LibraryItemKind.AUDIO }
        rule.runOnIdle { h.vm.play(listOf(song), 0) }
        rule.waitForTag(UiTags.MINI_PLAYER)
        assertTrue(rule.exists(mini))
        rule.runOnIdle { assertFalse(h.vm.player.ui.value.playing && h.vm.player.ui.value.current?.video == true) }
    }

    private val anyListRow = SemanticsMatcher("a video list row") { it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("video-list-row-") == true }

    @Test fun switchingVideosInTheListKeepsTheScreenAndTheList() {
        val h = Harness("library")
        openVideo(h)
        rule.onNodeWithTag("video-list-button").performClick()
        rule.waitForTag("video-list-sheet")
        rule.waitUntil(5_000) { rule.onAllNodes(anyListRow).fetchSemanticsNodes().size > 1 }
        val screens = PlayerProbe.screens
        val rows = rule.onAllNodes(anyListRow).fetchSemanticsNodes().size
        val current = "video-list-row-${video(h, 204).id}"
        val other = rule.onAllNodes(anyListRow).fetchSemanticsNodes().map { it.config[SemanticsProperties.TestTag] }.first { it != current }
        rule.onNodeWithTag(other).performClick()
        // straight away: the list never empties and the screen is the same instance
        rule.waitForIdle()
        assertTrue("list rows after the switch", rule.onAllNodes(anyListRow).fetchSemanticsNodes().size >= rows.coerceAtMost(2))
        assertTrue(rule.exists("video-list-sheet"))
        rule.waitUntil(8_000) { rule.runOnIdle { h.vm.video?.id } != video(h, 204).id }
        assertEquals(screens, PlayerProbe.screens)
        assertTrue(rule.exists(UiTags.VIDEO_PLAYER))
        assertEquals(1, surfaces())
    }

    @Test fun screenshots() {
        val h = Harness("library")
        openVideo(h)
        rule.waitForIdle(); shot("full")
        rule.onNodeWithTag("video-list-button").performClick()
        rule.waitForTag("video-list-sheet"); rule.waitForIdle(); shot("list")
        Espresso.pressBack(); rule.waitUntil(5_000) { !rule.exists("video-list-sheet") }
        toMini(h)
        rule.waitForIdle(); shot("mini-library")
    }

    private fun shot(name: String) {
        val bmp = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot() ?: return
        val dir = InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null) ?: return
        File(dir, "phone-mini-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
