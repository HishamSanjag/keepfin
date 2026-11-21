package app.keepfin.ui.server

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.merge.CombineDryRun
import app.keepfin.merge.CombinePreview
import app.keepfin.merge.CombineState
import app.keepfin.net.OutgoingJob
import app.keepfin.net.PeerHttpError
import app.keepfin.server.HTTPS_NEEDED
import app.keepfin.server.KeepRules
import app.keepfin.server.KeepUsage
import app.keepfin.server.SERVER_DEVICE_ID
import app.keepfin.server.ServerConnectResult
import app.keepfin.server.ServerConnectionInfo
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeApi
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerStatus
import app.keepfin.ui.devices.CombineTags
import app.keepfin.ui.devices.FakeDeviceCombine
import app.keepfin.ui.theme.KeepfinTheme
import app.keepfin.ui.theme.ThemeMode
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** A server for the screens: what it was asked is in [calls], what it answers is set by the test. */
internal class FakeServerApi(initial: ServerModeState = ServerModeState()) : ServerModeApi {
    val flow = MutableStateFlow(initial)
    val jobFlow = MutableStateFlow<List<OutgoingJob>>(emptyList())
    val calls = CopyOnWriteArrayList<String>()
    var rules = KeepRules()
    var connectFails: Throwable? = null
    var connectResult: (ServerModeState) -> ServerConnectResult = { ServerConnectResult(it) }
    var previewResult = CombinePreview(SERVER_DEVICE_ID, "Server", "lib2", "This phone", null)

    override val state: StateFlow<ServerModeState> get() = flow
    override val jobs: StateFlow<List<OutgoingJob>> get() = jobFlow

    override fun connect(url: String, person: String, password: String, deviceName: String?): ServerConnectResult {
        calls += "connect:$url:$person:$deviceName"
        connectFails?.let { throw it }
        val next = flow.value.copy(connection = ServerConnectionInfo(listOf(url), person, "lib"))
        flow.value = next
        return connectResult(next)
    }

    override fun syncNow() { calls += "sync" }
    override fun disconnect() { calls += "disconnect"; flow.value = ServerModeState() }
    override fun addAddress(url: String): Boolean { calls += "add:$url"; flow.value.connection?.let { flow.value = flow.value.copy(connection = it.copy(urls = it.urls + url)) }; return true }
    override fun removeAddress(url: String) { calls += "remove:$url"; flow.value.connection?.let { flow.value = flow.value.copy(connection = it.copy(urls = it.urls - url)) } }
    override fun combinePreview(): CombinePreview { calls += "preview"; return previewResult }
    override fun combineStart(keepMine: Boolean) { calls += "start:$keepMine" }
    override fun combineCancel() { calls += "cancel" }
    override fun keepUsage() = KeepUsage(3L * 1024 * 1024 * 1024, 8L * 1024 * 1024 * 1024, 20L * 1024 * 1024 * 1024, 100L * 1024 * 1024 * 1024)
    override fun keepRules(): KeepRules = rules
    override fun setKeepRules(rules: KeepRules) { calls += "rules"; this.rules = rules }
    override fun setItemAlways(itemId: String, always: Boolean) { calls += "item:$itemId:$always" }
    override fun setDownloadHere(on: Boolean) { calls += "here:$on"; flow.value = flow.value.copy(downloadHere = on) }
    override fun dismissJob(requestId: String) { calls += "dismiss:$requestId" }

    val sharedFlow = MutableStateFlow(app.keepfin.server.SharedState())
    var sharedRows = emptyList<app.keepfin.server.SharedItem>()
    var sharedFails: Throwable? = null
    override val shared: StateFlow<app.keepfin.server.SharedState> get() = sharedFlow
    override fun sharedItems(spaceId: String, after: String?, limit: Int) = sharedRows.filter { it.spaceId == spaceId && (after == null || it.id > after) }.take(limit)
    override fun setSharedKeep(spaceId: String, on: Boolean) {
        calls += "keep:$spaceId:$on"
        sharedFlow.value = sharedFlow.value.copy(spaces = sharedFlow.value.spaces.map { if (it.id == spaceId) it.copy(keep = on) else it })
    }
    override fun sharedFavorite(itemId: String, on: Boolean) { sharedFails?.let { throw it }; calls += "favorite:$itemId:$on" }
    override fun sharedAddToPlaylist(itemId: String, playlistId: String) { sharedFails?.let { throw it }; calls += "playlist:$itemId:$playlistId" }
    override fun sharedArt(itemId: String): java.io.File? = null
}

@RunWith(AndroidJUnit4::class)
class ServerScreensUiTest {
    @get:Rule val rule = createComposeRule()

    private val names = KeepNames(
        nameOf = { kind, id -> mapOf("s1" to "Podcasts", "p1" to "Gym", "i1" to "Midnight Drive")[id].takeIf { kind != KeepKind.Item || id == "i1" } },
        choices = { listOf(KeepChoice(KeepKind.Space, "s1", "Podcasts", "22 items"), KeepChoice(KeepKind.Playlist, "p1", "Gym", "48 items")) },
    )

    private fun connection(url: String = "http://192.168.1.20:8080") = ServerConnectionInfo(listOf(url), "Sama", "lib")
    private fun connected(state: ServerLinkState = ServerLinkState.Connected, needsCombine: Boolean = false) =
        ServerModeState(connection = connection(), status = ServerStatus(state, System.currentTimeMillis() - 120_000, null, null, "http://192.168.1.20:8080"), needsCombine = needsCombine, canStream = true)

    private fun showPage(api: ServerModeApi, combine: FakeDeviceCombine = FakeDeviceCombine()) {
        rule.setContent {
            KeepfinTheme(ThemeMode.LIGHT) {
                CompositionLocalProvider(LocalServerApi provides api, LocalServerCombine provides combine) {
                    Column(Modifier.verticalScroll(rememberScrollState())) { ServerPage(names) }
                }
            }
        }
    }

    private fun type(tag: String, text: String) = rule.onNodeWithTag(tag).performScrollTo().performTextInput(text)
    private fun fill(url: String) { type(ServerTags.ADDRESS, url); type(ServerTags.PERSON, "Sama"); type(ServerTags.PASSWORD, "secret") }

    @Test fun notConnectedExplainsAndAsksForTheSignIn() {
        showPage(FakeServerApi())
        rule.onNodeWithTag(ServerTags.INTRO).assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.CONNECT).assertIsNotEnabled()
        fill("192.168.1.20:8080")
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(ServerTags.FACTS) > 0 }
    }

    @Test fun anAddressNeedingHttpsIsRefusedWithoutAskingTheServer() {
        val api = FakeServerApi()
        showPage(api)
        fill("http://example.com")
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        rule.onNodeWithTag(ServerTags.ERROR).assertIsDisplayed()
        rule.onNodeWithText(HTTPS_NEEDED).assertIsDisplayed()
        assertTrue(api.calls.none { it.startsWith("connect") })
    }

    @Test fun aWrongPasswordShowsTheServersWordsInline() {
        val api = FakeServerApi().apply { connectFails = PeerHttpError(401, "password", "The name or password is not right.") }
        showPage(api)
        fill("http://192.168.1.20:8080")
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(ServerTags.ERROR) > 0 }
        rule.onNodeWithText("The name or password is not right.").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.CONNECT).assertIsDisplayed()
    }

    @Test fun aPhoneWithItsOwnLibraryGoesThroughTheCombineReview() {
        val api = FakeServerApi(connected(needsCombine = true))
        val combine = FakeDeviceCombine()
        showPage(api, combine)
        rule.onNodeWithTag(ServerTags.COMBINE_INTRO).assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.COMBINE_REVIEW).performScrollTo().performClick()
        rule.waitUntil(5_000) { combine.calls.contains("review:$SERVER_DEVICE_ID") }
        combine.flow.value = CombineState(
            mergeId = "m1", stage = "planned", peerDeviceId = SERVER_DEVICE_ID, libraryName = "Library", started = false,
            preview = CombineDryRun(items = 10, added = 5, linked = 2, keptDuplicates = 0, missingFiles = 0, differing = 0, playlists = 1, spaces = 2, reviewTotal = 0, otherItems = 40, review = emptyList()),
        )
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(CombineTags.REVIEW) > 0 }
        rule.onNodeWithTag(CombineTags.REVIEW).performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(CombineTags.COMBINE) > 0 }
        rule.onNodeWithTag(CombineTags.COMBINE).performClick()
        rule.waitUntil(5_000) { combine.calls.any { it.startsWith("start:$SERVER_DEVICE_ID") } }
    }

    @Test fun connectedShowsWhoAndHowItIsGoing() {
        showPage(FakeServerApi(connected()))
        // the address in use is shown in the summary and again in the address list
        rule.onAllNodesWithText("http://192.168.1.20:8080")[0].assertIsDisplayed()
        rule.onNodeWithText("Sama").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.STATE_LINE).assertIsDisplayed()
        rule.onNodeWithText("Connected").assertIsDisplayed()
    }

    @Test fun offlineIsToldOnThePage() {
        showPage(FakeServerApi(connected(ServerLinkState.Offline)))
        rule.onNodeWithText("Server offline · working on this phone").assertIsDisplayed()
    }

    @Test fun theChipIsQuietWhileConnectedAndSpeaksWhenTheServerIsOff() {
        val state = connected(ServerLinkState.Offline)
        assertEquals(null, chipFor(connected()))
        val chip = chipFor(state)!!
        var tapped = false
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { ServerChip(chip, onClick = { tapped = true }) } }
        rule.onNodeWithTag(ServerChipTags.CHIP).assertIsDisplayed()
        rule.onNodeWithText("Server offline · working on this phone").assertIsDisplayed()
        rule.onNodeWithTag(ServerChipTags.CHIP).performClick()
        assertTrue(tapped)
    }

    @Test fun stoppingAsksFirstAndKeepsTheLibrary() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.STOP).performScrollTo().performClick()
        rule.onNodeWithText("This phone keeps its library and every file. Changes stop going to the server.").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.STOP_CANCEL).performClick()
        assertFalse(api.calls.contains("disconnect"))
        rule.onNodeWithTag(ServerTags.STOP).performScrollTo().performClick()
        rule.onNodeWithTag(ServerTags.STOP_CONFIRM).performClick()
        rule.waitUntil(5_000) { api.calls.contains("disconnect") }
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(ServerTags.INTRO) > 0 }
    }

    @Test fun theLastAddressCannotBeRemovedAndAnotherCanBeAdded() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.removeAddress("http://192.168.1.20:8080")).assertDoesNotExist()
        type(ServerTags.ADD_ADDRESS_FIELD, "http://example.com")
        rule.onNodeWithTag(ServerTags.ADD_ADDRESS).performScrollTo().performClick()
        rule.onNodeWithTag(ServerTags.ADDRESS_ERROR).assertIsDisplayed()
        rule.onNodeWithText(HTTPS_NEEDED).assertIsDisplayed()
    }

    @Test fun keepRulesShowTheSplitTheListAndTheirEdits() {
        val api = FakeServerApi(connected()).apply { rules = KeepRules(spaces = setOf("s1"), playlists = setOf("p1")) }
        showPage(api)
        rule.onNodeWithTag(ServerKeepTags.BAR).performScrollTo().assertIsDisplayed()
        rule.onNodeWithText("You chose · 3 GB").assertIsDisplayed()
        rule.onNodeWithText("Automatic · 8 GB").assertIsDisplayed()
        rule.onNodeWithText("Podcasts").performScrollTo().assertIsDisplayed()
        rule.onNodeWithText("Gym").assertIsDisplayed()
        rule.onNodeWithTag(ServerKeepTags.remove(KeepKind.Playlist, "p1")).performScrollTo().performClick()
        rule.waitUntil(5_000) { api.calls.contains("rules") }
        assertEquals(setOf("s1"), api.rules.spaces)
        assertTrue(api.rules.playlists.isEmpty())
        rule.onNodeWithTag(ServerKeepTags.ADD).performScrollTo().performClick()
        rule.onNodeWithTag(ServerKeepTags.pick(KeepKind.Playlist, "p1")).performClick()
        rule.waitUntil(5_000) { api.rules.playlists == setOf("p1") }
    }

    @Test fun downloadHereIsASwitch() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.DOWNLOAD_HERE).performScrollTo().performClick()
        rule.waitUntil(5_000) { api.calls.contains("here:true") }
    }

    @Test fun serverDownloadsShowLikeDownloadOnRowsAndRefusalsCarryTheServersWords() {
        val job = OutgoingJob("r1", "server", "Server", "https://example.com/a", JSONObject(), null, null, 1, 1, "downloading", percent = 42.0, title = "A song")
        val refused = OutgoingJob("r2", "server", "Server", "https://example.com/b", JSONObject(), null, null, 2, 2, "refused", error = "That link is not allowed on this server.")
        var dismissed: String? = null
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { ServerJobsSection(listOf(job, refused)) { dismissed = it } } }
        rule.onNodeWithText("A song").assertIsDisplayed()
        rule.onNodeWithText("On the server · Downloading · 42%").assertIsDisplayed()
        rule.onNodeWithText("On the server · Refused").assertIsDisplayed()
        rule.onNodeWithText("That link is not allowed on this server.").assertIsDisplayed()
        rule.onNodeWithTag(ServerJobTags.dismiss("r2")).performClick()
        assertEquals("r2", dismissed)
    }

    @Test fun signedOutAsksToSignInAgainAndRemovedOffersToForget() {
        val signedOut = FakeServerApi(connected(ServerLinkState.SignedOut))
        showPage(signedOut)
        rule.onNodeWithText("Sign in to the server again").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.CONNECT).assertIsNotEnabled()
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int =
        onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
