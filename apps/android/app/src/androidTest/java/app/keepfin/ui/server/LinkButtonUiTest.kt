package app.keepfin.ui.server

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.server.ServerConnectionInfo
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerStatus
import app.keepfin.ui.theme.KeepfinTheme
import app.keepfin.ui.theme.ThemeMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LinkButtonUiTest {
    @get:Rule val rule = createComposeRule()

    private fun state(link: ServerLinkState, url: String = "http://192.168.1.20:8080") = ServerModeState(
        connection = ServerConnectionInfo(listOf(url), "Sama", "lib"),
        status = ServerStatus(link, System.currentTimeMillis() - 120_000, null, null, url),
    )

    private var settingsOpened = 0

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int = onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size

    private fun show(api: FakeServerApi) {
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { LinkButtonContent(api, onOpenServerSettings = { settingsOpened++ }) } }
    }

    private fun openSheet() { rule.onNodeWithTag(LinkTags.BUTTON).performClick(); rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(LinkTags.SHEET) > 0 } }

    @Test fun connectedHomeServer() {
        show(FakeServerApi(state(ServerLinkState.Connected)))
        rule.onNodeWithTag(LinkTags.BUTTON).assertIsDisplayed()
        rule.onNodeWithTag(LinkTags.DOT, useUnmergedTree = true).assertIsDisplayed()
        openSheet()
        rule.onNodeWithText("Sama").assertIsDisplayed()
        rule.onNodeWithText("Signed in to 192.168.1.20:8080").assertIsDisplayed()
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Connected through your home network")
        rule.onNodeWithTag(LinkTags.SYNCED).assertTextContains("Synced 2 minutes ago")
        rule.onNodeWithTag(LinkTags.SETTINGS).performClick()
        assertEquals(1, settingsOpened)
    }

    @Test fun tailscaleAndTheOtherStatesSayTheirWords() {
        val api = FakeServerApi(state(ServerLinkState.Connected, "https://box.tail1234.ts.net"))
        show(api)
        openSheet()
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Connected through Tailscale")
        api.flow.value = state(ServerLinkState.Offline)
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Server off · this phone keeps working and catches up later")
        api.flow.value = state(ServerLinkState.Syncing)
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Syncing…")
        api.flow.value = state(ServerLinkState.SignedOut)
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("The server signed this phone out. Sign in again to carry on.")
        rule.onNodeWithTag(LinkTags.SIGN_IN).assertTextEquals("Sign in again")
        api.flow.value = state(ServerLinkState.Removed)
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("You were removed from the server")
        rule.onNodeWithTag(LinkTags.FORGET).performClick()
        rule.waitUntil(5_000) { api.calls.contains("disconnect") }
    }

    @Test fun syncNowAsksTheServerToSync() {
        val api = FakeServerApi(state(ServerLinkState.Connected))
        show(api)
        openSheet()
        rule.onNodeWithTag(LinkTags.SYNC_NOW).performClick()
        rule.waitUntil(5_000) { api.calls.contains("sync") }
    }

    @Test fun pauseAndLeaveAskFirstAndPausedHasResume() {
        val api = FakeServerApi(state(ServerLinkState.Connected))
        show(api)
        openSheet()
        rule.onNodeWithTag(LinkTags.PAUSE).performClick()
        rule.onNodeWithText("Pause using the server?").assertIsDisplayed()
        rule.onNodeWithTag(PauseLeaveTags.PAUSE_CANCEL).performClick()
        assertFalse(api.calls.contains("pause"))
        rule.onNodeWithTag(LinkTags.PAUSE).performClick()
        rule.onNodeWithTag(PauseLeaveTags.PAUSE_NOW).performClick()
        rule.waitUntil(5_000) { api.calls.contains("pause") }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(LinkTags.RESUME) > 0 }
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Paused. This phone works on its own until you start using the server again.")
        rule.onNodeWithTag(LinkTags.RESUME).performClick()
        rule.waitUntil(5_000) { api.calls.contains("resume") }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(LinkTags.PAUSE) > 0 }
        rule.onNodeWithTag(LinkTags.LEAVE).performClick()
        rule.onNodeWithTag(PauseLeaveTags.LEAVE_CONFIRM).performClick()
        rule.waitUntil(5_000) { api.calls.contains("leave") }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(LinkTags.CONNECT) > 0 }
    }

    @Test fun statusPillShowsOnlyWhatIsNotNormalAndOpensTheSheet() {
        val api = FakeServerApi(state(ServerLinkState.Connected))
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { androidx.compose.foundation.layout.Column { LinkStatusContent(api) { settingsOpened++ } } } }
        assertEquals(0, rule.onAllNodesWithTagCount(StatusPillTags.PILL))
        api.flow.value = state(ServerLinkState.Offline)
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(StatusPillTags.PILL) > 0 }
        rule.onNodeWithText("Server off").assertIsDisplayed()
        // a sync shows only once it has run a moment
        api.flow.value = state(ServerLinkState.Syncing)
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(StatusPillTags.PILL) == 0 }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(StatusPillTags.PILL) > 0 }
        rule.onNodeWithText("Syncing…").assertIsDisplayed()
        api.flow.value = state(ServerLinkState.Offline)
        rule.waitUntil(5_000) { rule.onAllNodes(androidx.compose.ui.test.hasText("Server off")).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithTag(StatusPillTags.PILL).performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(LinkTags.SHEET) > 0 }
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Server off · this phone keeps working and catches up later")
    }

    @Test fun notConnectedShowsThisPhoneAndConnect() {
        show(FakeServerApi())
        openSheet()
        rule.onNodeWithText("This phone").assertIsDisplayed()
        rule.onNodeWithTag(LinkTags.STATE).assertTextEquals("Your library is on this phone.")
        rule.onNodeWithTag(LinkTags.CONNECT).assertTextEquals("Connect to a server")
        rule.onNodeWithTag(LinkTags.CONNECT).performClick()
        assertTrue(settingsOpened == 1)
    }
}
