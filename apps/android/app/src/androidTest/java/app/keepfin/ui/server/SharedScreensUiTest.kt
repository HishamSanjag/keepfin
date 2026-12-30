package app.keepfin.ui.server

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.server.SharedItem
import app.keepfin.server.SharedNeedsServer
import app.keepfin.server.SharedSpace
import app.keepfin.server.SharedState
import app.keepfin.ui.theme.KeepfinTheme
import app.keepfin.ui.theme.ThemeMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** The shared-space screens over a fake server: what shows, what is dimmed offline, and what each action asks for. */
@RunWith(AndroidJUnit4::class)
class SharedScreensUiTest {
    @get:Rule val rule = createComposeRule()

    private val space = SharedSpace("sp1", "Road trip", "music", "Sama", "view", 2, 3_000_000L)
    private val kept = SharedItem("a", "sp1", "Midnight Drive", artist = "Nova", media = "audio", content = "sha256:" + "a".repeat(64), size = 1_000_000, kept = true)
    private val remote = SharedItem("b", "sp1", "Open Road", artist = "Nova", media = "audio", content = "sha256:" + "b".repeat(64), size = 2_000_000)

    private fun api(online: Boolean = true) = FakeServerApi().apply {
        sharedFlow.value = SharedState(listOf(space), online)
        sharedRows = listOf(kept, remote)
    }

    private fun showScreen(api: FakeServerApi, played: MutableList<Triple<List<String>, Int, Boolean>> = ArrayList(), playlists: List<PlaylistChoice> = listOf(PlaylistChoice("p1", "Gym"))) {
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { SharedSpaceScreen(api, "sp1", playlists, onBack = {}, onPlay = { ids, i, w -> played += Triple(ids, i, w) }) } }
    }

    @Test fun theSectionListsSharedSpacesWithTheOwner() {
        val api = api()
        var opened: String? = null
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { SharedWithYouSection(api) { opened = it } } }
        rule.onNodeWithTag(SharedTags.SECTION).assertIsDisplayed()
        rule.onNodeWithText("from Sama", substring = true).assertIsDisplayed()
        rule.onNodeWithTag(SharedTags.space("sp1")).performClick()
        assertEquals("sp1", opened)
    }

    @Test fun theSectionIsAbsentWhenNothingIsShared() {
        val api = FakeServerApi()
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { SharedWithYouSection(api) {} } }
        rule.onAllNodesWithTagCount(SharedTags.SECTION).let { assertEquals(0, it) }
    }

    @Test fun anItemPlaysFromTheQueueOfWhatCanPlay() {
        val played = ArrayList<Triple<List<String>, Int, Boolean>>()
        showScreen(api(), played)
        rule.onNodeWithTag(SharedTags.item("b")).performClick()
        assertEquals(listOf("shared:a", "shared:b"), played.single().first)
        assertEquals(1, played.single().second)
    }

    @Test fun offlineOnlyKeptItemsPlayAndTheOthersSayWhy() {
        val played = ArrayList<Triple<List<String>, Int, Boolean>>()
        showScreen(api(online = false), played)
        rule.onNodeWithTag(SharedTags.OFFLINE).assertIsDisplayed()
        rule.onNodeWithText("Needs the server").assertIsDisplayed()
        rule.onNodeWithTag(SharedTags.item("b")).performClick()
        assertTrue(played.isEmpty())
        rule.onNodeWithTag(SharedTags.item("a")).performClick()
        assertEquals(listOf("shared:a"), played.single().first)
    }

    @Test fun theKeepSwitchAsksTheEngine() {
        val api = api()
        showScreen(api)
        rule.onNodeWithTag(SharedTags.KEEP).performClick()
        rule.waitUntil(5_000) { api.calls.contains("keep:sp1:true") }
    }

    @Test fun favouriteAndAddToPlaylistReachTheEngine() {
        val api = api()
        showScreen(api)
        rule.onNodeWithTag(SharedTags.menu("a")).performClick()
        rule.onNodeWithTag(SharedTags.FAVORITE).performClick()
        rule.waitUntil(5_000) { api.calls.contains("favorite:a:true") }
        rule.onNodeWithTag(SharedTags.menu("a")).performClick()
        rule.onNodeWithTag(SharedTags.ADD_TO).performClick()
        rule.onNodeWithTag(SharedTags.playlist("p1")).performClick()
        rule.waitUntil(5_000) { api.calls.contains("playlist:a:p1") }
    }

    @Test fun anActionOfflineSaysItNeedsTheServer() {
        val api = api().apply { sharedFails = SharedNeedsServer() }
        showScreen(api)
        rule.onNodeWithTag(SharedTags.menu("a")).performClick()
        rule.onNodeWithTag(SharedTags.FAVORITE).performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(SharedTags.MESSAGE) > 0 }
        rule.onNodeWithText("Needs the server.").assertIsDisplayed()
    }

    @Test fun aRevokedSpaceSaysSo() {
        val api = api().apply { sharedFlow.value = SharedState(emptyList(), true) }
        showScreen(api)
        rule.onNodeWithText("This space is not shared with you any more", substring = true).assertIsDisplayed()
    }
}

private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int = onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
