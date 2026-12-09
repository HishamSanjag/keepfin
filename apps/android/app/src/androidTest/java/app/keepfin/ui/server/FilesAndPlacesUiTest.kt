package app.keepfin.ui.server

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.core.places.ItemPlaces
import app.keepfin.server.RemoveOutcome
import app.keepfin.server.ServerConnectionInfo
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerStatus
import app.keepfin.ui.settings.FreeUpGroup
import app.keepfin.ui.settings.FreeUpTags
import app.keepfin.ui.settings.WhereTags
import app.keepfin.ui.settings.WhereFilesBody
import app.keepfin.ui.theme.KeepfinTheme
import app.keepfin.ui.theme.ThemeMode
import app.keepfin.where.PlaceKind
import app.keepfin.where.WhereFilesUi
import app.keepfin.where.WherePlace
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Place states on the cards, the server as a place in Where your files are, and Free up space on this phone. */
@RunWith(AndroidJUnit4::class)
class FilesAndPlacesUiTest {
    @get:Rule val rule = createComposeRule()

    private fun connected() = ServerModeState(connection = ServerConnectionInfo(listOf("http://192.168.1.20:8080"), "Sama", "lib"), status = ServerStatus(ServerLinkState.Connected), canStream = true)

    @Test fun everyStateHasItsLineAndMarkFromTheCore() {
        val marks = ServerMarks(connected = true, offline = false, waitingUpload = setOf("up"), coming = mapOf("c" to 25))
        rule.setContent {
            KeepfinTheme(ThemeMode.LIGHT) {
                androidx.compose.foundation.layout.Column {
                    for (id in listOf("far", "up", "c")) PlaceMark(id, ItemPlaces.itemPlace(placeInput(marks, id, remote = id != "up")))
                    PlaceLine("far", ItemPlaces.itemPlace(placeInput(marks, "far", remote = true)))
                    PlaceLine("up", ItemPlaces.itemPlace(placeInput(marks, "up", remote = false)))
                    PlaceLine("c", ItemPlaces.itemPlace(placeInput(marks, "c", remote = true)))
                }
            }
        }
        rule.onNodeWithTag(PlaceTags.line("far")).assertTextContains("On your server")
        rule.onNodeWithTag(PlaceTags.line("up")).assertTextContains("Only on this phone")
        rule.onNodeWithTag(PlaceTags.line("c")).assertTextContains("Coming to this phone · 25%")
        for (id in listOf("far", "up", "c")) rule.onNodeWithTag(PlaceTags.mark(id)).assertIsDisplayed()
    }

    @Test fun anUnreachableServerDimsTheStateAndSaysWhy() {
        val place = ItemPlaces.itemPlace(placeInput(ServerMarks(connected = true, offline = true), "far", remote = true))
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { PlaceLine("far", place); PlaceMark("far", place) } }
        rule.onNodeWithTag(PlaceTags.line("far")).assertTextContains("On your server · connect to play")
        assertEquals("Server off", ItemPlaces.reasonWords(place))
    }

    @Test fun whereYourFilesAreListsTheServerFirstAfterThisPhone() {
        val ui = WhereFilesUi(
            true,
            listOf(
                WherePlace("this", PlaceKind.THIS_DEVICE, "android", "This phone", "Everything", 10, "up to date", null),
                WherePlace("server", PlaceKind.SERVER, null, "Your server", "Everything", 10, "up to date · 2 min ago", null),
            ),
        )
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { WhereFilesBody(ui, {}, {}) } }
        rule.onNodeWithTag(WhereTags.row("server")).assertIsDisplayed()
        rule.onNodeWithText("Your server").assertIsDisplayed()
        rule.onNodeWithText("up to date · 2 min ago", substring = true).assertIsDisplayed()
    }

    @Test fun freeUpSaysHowMuchItFreesFirstAndThenRemoves() {
        val api = FakeServerApi(connected())
        api.freePlan = RemoveOutcome(3, 4_000_000_000L, 0)
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { FreeUpGroup(api) } }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(FreeUpTags.BUTTON) > 0 }
        rule.onNodeWithTag(FreeUpTags.BUTTON).performClick()
        rule.onNodeWithTag(FreeUpTags.CONFIRM_TEXT).assertTextContains(app.keepfin.core.places.FreeUpWords.confirm(4_000_000_000L, true))
        rule.onNodeWithTag(FreeUpTags.CONFIRM).performClick()
        rule.waitUntil(5_000) { api.calls.contains("freeUp:true") }
        rule.onNodeWithTag(FreeUpTags.DONE).assertTextContains(app.keepfin.core.places.FreeUpWords.done(4_000_000_000L, 3))
    }

    @Test fun freeUpSaysNothingToFreeAndTheButtonIsOff() {
        val api = FakeServerApi(connected())
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { FreeUpGroup(api) } }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(FreeUpTags.NOTHING) > 0 }
        rule.onNodeWithTag(FreeUpTags.BUTTON).assertIsNotEnabled()
        assertTrue(api.calls.none { it == "freeUp:true" })
    }
}

private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int = onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
