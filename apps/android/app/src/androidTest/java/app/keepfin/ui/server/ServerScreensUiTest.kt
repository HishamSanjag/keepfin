package app.keepfin.ui.server

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.printToLog
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.merge.CombineDryRun
import app.keepfin.merge.CombinePreview
import app.keepfin.merge.CombineState
import app.keepfin.net.OutgoingJob
import app.keepfin.net.PeerHttpError
import app.keepfin.server.FoundServer
import app.keepfin.server.HTTPS_NEEDED
import app.keepfin.server.KeepRules
import app.keepfin.server.KeepUsage
import app.keepfin.server.SERVER_DEVICE_ID
import app.keepfin.server.ServerConnectResult
import app.keepfin.server.ServerAccountError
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
import org.junit.Before
import org.junit.Rule
import app.keepfin.server.RemoveOutcome
import androidx.compose.ui.test.assertTextEquals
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
    var found = listOf(FoundServer("http://192.168.1.20:8080", "1.2.3", setup = false), FoundServer("http://192.168.1.30:8080", "1.2.3", setup = true))
    var previewResult = CombinePreview(SERVER_DEVICE_ID, "Server", "lib2", "This phone", null)

    override val state: StateFlow<ServerModeState> get() = flow
    override val jobs: StateFlow<List<OutgoingJob>> get() = jobFlow
    val historyFlow = MutableStateFlow(app.keepfin.server.HistoryState())
    override val history: StateFlow<app.keepfin.server.HistoryState> get() = historyFlow

    override fun connect(url: String, person: String, password: String, deviceName: String?): ServerConnectResult {
        calls += "connect:$url:$person:$deviceName"
        connectFails?.let { throw it }
        val next = flow.value.copy(connection = ServerConnectionInfo(listOf(url), person, "lib"), status = ServerStatus(ServerLinkState.Connected))
        flow.value = next
        return connectResult(next)
    }

    override fun syncNow() { calls += "sync" }
    override fun findServers(): List<FoundServer> { calls += "find"; return found }
    override fun disconnect() { calls += "disconnect"; flow.value = ServerModeState() }
    var onlyServer = app.keepfin.server.OnlyOnServer(12, 3_650_000_000L)
    var held = 412L
    var freePlan = RemoveOutcome(0, 0, 0)
    val extras = HashMap<String, app.keepfin.server.ServerJobExtra>()
    override fun jobExtra(requestId: String) = extras[requestId]
    override fun jobAction(requestId: String, verb: String): String? { calls += "job:$verb:$requestId"; return null }
    override fun downloadHereInstead(requestId: String): String? { calls += "here-instead:$requestId"; return null }
    override fun removeHistory(id: String) { calls += "history-remove:$id" }
    override fun freeUp(apply: Boolean): RemoveOutcome { calls += "freeUp:$apply"; return freePlan }
    override fun pause() { calls += "pause"; flow.value = flow.value.copy(paused = true) }
    override fun resume() { calls += "resume"; flow.value = flow.value.copy(paused = false) }
    override fun leave(): String? { calls += "leave"; disconnect(); return null }
    override fun onlyOnServer() = onlyServer
    override fun heldHere() = held
    override fun getOnlyOnServer(): Int { calls += "getAll"; return 0 }
    override fun addAddress(url: String): Boolean { calls += "add:$url"; flow.value.connection?.let { flow.value = flow.value.copy(connection = it.copy(urls = it.urls + url)) }; return true }
    override fun removeAddress(url: String) { calls += "remove:$url"; flow.value.connection?.let { flow.value = flow.value.copy(connection = it.copy(urls = it.urls - url)) } }
    override fun combinePreview(): CombinePreview { calls += "preview"; return previewResult }
    override fun combineStart(keepMine: Boolean) { calls += "start:$keepMine" }
    override fun combineCancel() { calls += "cancel" }
    override fun keepUsage() = KeepUsage(3L * 1024 * 1024 * 1024, 8L * 1024 * 1024 * 1024, 20L * 1024 * 1024 * 1024, 100L * 1024 * 1024 * 1024)
    override fun keepRules(): KeepRules = rules
    override fun setKeepRules(rules: KeepRules) { calls += "rules"; this.rules = rules }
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

    /** A page another test asked for and never opened would open here. */
    @Before fun nothingAsked() { ConnectRequest.take() }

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
    private fun tagCount(tag: String) = rule.onAllNodesWithTagCount(tag)
    private fun waitFor(tag: String) = rule.waitUntil(5_000) { tagCount(tag) > 0 }

    /** Settings › Server > "Connect to a server" > the typed address > Continue: the sign-in step. */
    private fun openSignInFor(url: String) {
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        // the search on opening has finished
        waitFor(ServerTags.LOOK_AGAIN)
        type(ServerTags.ADDRESS, url)
        rule.onNodeWithTag(ServerTags.CONTINUE).performScrollTo().assertIsEnabled()
        // the keyboard's Go key continues (a tap on Continue can land while the keyboard is still sliding in)
        rule.onNodeWithTag(ServerTags.ADDRESS).performImeAction()
        waitFor(ServerTags.PERSON)
    }
    private fun signIn() { type(ServerTags.PERSON, "Sama"); type(ServerTags.PASSWORD, "secret") }

    @Test fun notConnectedExplainsAndConnectsThroughTheScreen() {
        val api = FakeServerApi()
        showPage(api)
        rule.onNodeWithTag(ServerTags.INTRO).assertIsDisplayed()
        openSignInFor("192.168.1.20:8080")
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().assertIsNotEnabled()
        signIn()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().assertIsEnabled().performClick()
        waitFor(ServerTags.FACTS)
        assertTrue(api.calls.contains("connect:http://192.168.1.20:8080:Sama:${android.os.Build.MODEL}"))
        rule.onNodeWithTag(ServerTags.CONNECT_CLOSE).assertDoesNotExist()
    }

    @Test fun theSearchRunsByItselfAndOnlyASetUpServerCanBePicked() {
        val api = FakeServerApi()
        showPage(api)
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        waitFor("server-found-http://192.168.1.20:8080")
        assertTrue(api.calls.contains("find"))
        rule.onNodeWithText("Found on your networks:").assertIsDisplayed()
        rule.onNodeWithText("Not set up yet: open http://192.168.1.30:8080 in a browser to create the owner first.").assertIsDisplayed()
        rule.onNodeWithTag("server-found-http://192.168.1.30:8080").assertHasNoClickAction()
        rule.onNodeWithTag("server-found-http://192.168.1.20:8080").assertHasClickAction().performClick()
        waitFor(ServerTags.PERSON)
        // the picture and the line above the form both name the chosen server
        rule.onAllNodesWithText("192.168.1.20:8080").onFirst().assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.BACK).performClick()
        waitFor(ServerTags.ADDRESS)
    }

    @Test fun whenNoServerAnswersTheScreenSaysSo() {
        showPage(FakeServerApi().apply { found = emptyList() })
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        rule.waitUntil(5_000) { rule.onAllNodesWithText(NO_SERVER_ANSWERED).fetchSemanticsNodes().isNotEmpty() }
    }

    @Test fun closingTheScreenConnectsNothing() {
        val api = FakeServerApi()
        showPage(api)
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        waitFor(ServerTags.CONNECT_CLOSE)
        rule.onNodeWithTag(ServerTags.CONNECT_CLOSE).performClick()
        waitFor(ServerTags.INTRO)
        assertTrue(api.calls.none { it.startsWith("connect") })
        // and the system Back button closes it as well
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        waitFor(ServerTags.CONNECT_CLOSE)
        androidx.test.uiautomator.UiDevice.getInstance(androidx.test.platform.app.InstrumentationRegistry.getInstrumentation()).pressBack()
        rule.waitUntil(5_000) { tagCount(ServerTags.CONNECT_CLOSE) == 0 }
    }

    @Test fun anAddressNeedingHttpsIsRefusedWithoutAskingTheServer() {
        val api = FakeServerApi()
        showPage(api)
        rule.onNodeWithTag(ServerTags.OPEN_CONNECT).performClick()
        waitFor(ServerTags.ADDRESS)
        type(ServerTags.ADDRESS, "http://example.com")
        rule.onNodeWithTag(ServerTags.ADDRESS).performImeAction()
        waitFor(ServerTags.ERROR)
        // the keyboard stays up after Go, so the words may sit under it
        rule.onNodeWithTag(ServerTags.ERROR).performScrollTo().assertIsDisplayed()
        rule.onNodeWithText(HTTPS_NEEDED).assertExists()
        assertTrue(api.calls.none { it.startsWith("connect") })
    }

    @Test fun aWrongPasswordShowsTheServersWordsInline() {
        val api = FakeServerApi().apply { connectFails = PeerHttpError(401, "password", "The name or password is not right.") }
        showPage(api)
        openSignInFor("http://192.168.1.20:8080")
        signIn()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        waitFor(ServerTags.ERROR)
        rule.onNodeWithTag(ServerTags.ERROR).performScrollTo()
        rule.onNodeWithText("The name or password is not right.").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().assertIsDisplayed()
    }

    @Test fun anUnreachableServerIsExplainedInlineAndTheScreenStays() {
        val api = FakeServerApi().apply { connectFails = java.net.ConnectException("refused") }
        showPage(api)
        openSignInFor("http://192.168.1.20:8080")
        signIn()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        waitFor(ServerTags.ERROR)
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().assertIsDisplayed()
    }

    @Test fun anEmptyPhoneJoinsTheServersLibraryAndSaysSo() {
        // as the real server mode: while the server's library comes over, the libraries still differ
        val api = FakeServerApi()
        api.connectResult = { api.flow.value = it.copy(needsCombine = true); ServerConnectResult(api.flow.value, joining = true) }
        showPage(api)
        openSignInFor("http://192.168.1.20:8080")
        signIn()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        waitFor(ServerTags.JOINING)
        rule.onNodeWithText("Bringing your library from the server…").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.CONNECT_CLOSE).assertDoesNotExist()
        // the library has come over: the screen closes and the page shows the connected server
        api.flow.value = api.flow.value.copy(needsCombine = false)
        waitFor(ServerTags.FACTS)
        rule.onNodeWithTag(ServerTags.JOINING).assertDoesNotExist()
    }

    @Test fun aPhoneWithItsOwnLibraryReachesStepThreeAndTheCombineReview() {
        val api = FakeServerApi()
        api.connectResult = { api.flow.value = it.copy(needsCombine = true); ServerConnectResult(api.flow.value, needsCombine = true) }
        val combine = FakeDeviceCombine()
        showPage(api, combine)
        openSignInFor("http://192.168.1.20:8080")
        signIn()
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().performClick()
        waitFor(ServerTags.COMBINE_REVIEW)
        rule.onNodeWithText("Step 3 of 3").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.COMBINE_REVIEW).performScrollTo().performClick()
        rule.waitUntil(5_000) { combine.calls.contains("review:$SERVER_DEVICE_ID") }
        combine.flow.value = CombineState(
            mergeId = "m1", stage = "planned", peerDeviceId = SERVER_DEVICE_ID, libraryName = "Library", started = false,
            preview = CombineDryRun(items = 10, added = 5, linked = 2, keptDuplicates = 0, missingFiles = 0, differing = 0, playlists = 1, spaces = 2, reviewTotal = 0, otherItems = 40, review = emptyList()),
        )
        waitFor(CombineTags.REVIEW)
        rule.onNodeWithTag(CombineTags.REVIEW).performClick()
        waitFor(CombineTags.COMBINE)
        rule.onNodeWithTag(CombineTags.COMBINE).performClick()
        rule.waitUntil(5_000) { combine.calls.any { it.startsWith("start:$SERVER_DEVICE_ID") } }
    }

    @Test fun aPhoneWithItsOwnLibraryAlreadyConnectedShowsTheCombineOnThePage() {
        showPage(FakeServerApi(connected(needsCombine = true)))
        rule.onNodeWithTag(ServerTags.COMBINE_INTRO).assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.COMBINE_REVIEW).performScrollTo().assertIsDisplayed()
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
        rule.onNodeWithText("Server off · working on this phone").assertIsDisplayed()
    }

    @Test fun pauseAsksWithTheRealCountAndCanBringThemFirst() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.PAUSE).performScrollTo().performClick()
        rule.onNodeWithText("12 items (3.4 GB) are only on your server. Get them on this phone first?").assertIsDisplayed()
        rule.onNodeWithTag(PauseLeaveTags.PAUSE_CANCEL).performClick()
        assertFalse(api.calls.contains("pause"))
        rule.onNodeWithTag(ServerTags.PAUSE).performScrollTo().performClick()
        rule.onNodeWithTag(PauseLeaveTags.PAUSE_PRIMARY).performClick()
        rule.waitUntil(5_000) { api.calls.contains("pause") }
        assertTrue(api.calls.indexOf("getAll") in 0 until api.calls.indexOf("pause"))
        rule.waitUntil(5_000) { rule.onAllNodesWithTagCount(ServerTags.RESUME) > 0 }
    }

    @Test fun pauseNowDoesNotBringAnything() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.PAUSE).performScrollTo().performClick()
        rule.onNodeWithTag(PauseLeaveTags.PAUSE_NOW).performClick()
        rule.waitUntil(5_000) { api.calls.contains("pause") }
        assertFalse(api.calls.contains("getAll"))
    }

    @Test fun leaveSaysWhatThePhoneKeepsAndWhatStaysOnTheServer() {
        val api = FakeServerApi(connected())
        showPage(api)
        rule.onNodeWithTag(ServerTags.LEAVE).performScrollTo().performClick()
        rule.onNodeWithText("This phone keeps the 412 items it holds. 12 items stay only on your server and leave this phone's list.").assertIsDisplayed()
        rule.onNodeWithTag(PauseLeaveTags.LEAVE_CANCEL).performClick()
        assertFalse(api.calls.contains("leave"))
        rule.onNodeWithTag(ServerTags.LEAVE).performScrollTo().performClick()
        rule.onNodeWithTag(PauseLeaveTags.LEAVE_CONFIRM).performClick()
        rule.waitUntil(5_000) { api.calls.contains("leave") }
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

    private fun phoneActions(calls: MutableList<String>) = app.keepfin.ui.jobs.JobActions(
        open = {}, share = {}, saveCopy = {}, showSource = {}, pause = { calls += "local:pause:$it" }, resume = {}, cancel = {}, retry = {}, retrySave = {}, remove = {}, delete = {},
    )

    private fun serverJob(state: String, reachable: Boolean = true, coming: Int? = null, picture: String? = null) = ServerJobModel.toJob(
        OutgoingJob(
            "r1", "server", "Server", "https://example.com/a", JSONObject().put("type", "video"), null, null, 1, 1, state, percent = 42.0,
            job = JSONObject().put("title", "A long documentary").put("label", "1080p · MP4").put("provider", "YouTube").put("duration", 3600.0).put("percent", 42.0)
                .put("speed", 2_000_000).put("eta", 90).put("downloadedBytes", 21_000_000).put("totalBytes", 50_000_000),
        ),
        null, reachable, coming, itemHere = false, picture = picture,
    )

    @Test fun aServerDownloadIsTheSameRowAsALocalOneWithOnlyOnYourServerAdded() {
        val api = FakeServerApi(connected())
        val calls = CopyOnWriteArrayList<String>()
        val context = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
        val pic = java.io.File(context.cacheDir, "server-row.png")
        android.graphics.Bitmap.createBitmap(32, 18, android.graphics.Bitmap.Config.ARGB_8888).also { it.eraseColor(android.graphics.Color.rgb(200, 60, 40)) }
            .compress(android.graphics.Bitmap.CompressFormat.PNG, 100, pic.outputStream())
        val server = serverJob("downloading", picture = android.net.Uri.fromFile(pic).toString())
        val local = server.copy(id = "local-1", onServer = null)
        val actions = phoneActions(calls).withServer(api, null)
        rule.setContent {
            KeepfinTheme(ThemeMode.LIGHT) {
                Column { app.keepfin.ui.jobs.JobRow(local, actions); app.keepfin.ui.jobs.JobRow(server, actions) }
            }
        }
        // the same fields in both rows
        assertEquals(2, rule.onAllNodesWithText("A long documentary", useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(2, rule.onAllNodesWithText("YouTube · 1080p · MP4", useUnmergedTree = true).fetchSemanticsNodes().size)
        fun statusOf(id: String) = rule.onNodeWithTag(app.keepfin.ui.UiTags.jobStatus(id), useUnmergedTree = true).assertIsDisplayed().fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString { it.text }
        assertEquals(statusOf("local-1"), statusOf("server:r1"))
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobThumb("local-1"), useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobThumb("server:r1"), useUnmergedTree = true).assertIsDisplayed()
        // only the server row says where it runs, next to its title, and there is no separate section
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobOnServer("server:r1"), useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobOnServer("local-1"), useUnmergedTree = true).assertDoesNotExist()
        assertEquals(1, rule.onAllNodesWithText("on your server", useUnmergedTree = true).fetchSemanticsNodes().size)
        rule.onNodeWithText("Downloads on your server").assertDoesNotExist()
        rule.onNodeWithTag("server-jobs").assertDoesNotExist()
        // the buttons of the two rows do their own thing
        val pauses = rule.onAllNodesWithContentDescription("Pause A long documentary")
        pauses[0].performClick()
        pauses[1].performClick()
        rule.waitUntil(5_000) { api.calls.contains("job:pause:r1") && calls.contains("local:pause:local-1") }
        saveScreenshot("phone-server-rows.png")
    }

    private fun saveScreenshot(name: String) {
        val context = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
        val file = java.io.File(context.getExternalFilesDir(null), name)
        file.outputStream().use { rule.onRoot().captureToImage().asAndroidBitmap().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun aServerDownloadShowsItsStagesAndOffersThisPhoneWhenTheServerIsGone() {
        val api = FakeServerApi(connected())
        val actions = phoneActions(CopyOnWriteArrayList()).withServer(api, null)
        val job = androidx.compose.runtime.mutableStateOf(serverJob("downloading", coming = null))
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { app.keepfin.ui.jobs.JobRow(job.value, actions) } }
        rule.onRoot().printToLog("DBG")
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobOnServer("server:r1"), useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobHere("server:r1")).assertDoesNotExist()
        job.value = serverJob("completed", coming = 60)
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobOnServer("server:r1"), useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobStatus("server:r1"), useUnmergedTree = true).assertTextContains("Coming to this phone", substring = true)
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobStatus("server:r1"), useUnmergedTree = true).assertTextContains("60%", substring = true)
        job.value = serverJob("downloading", reachable = false)
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobOnServer("server:r1"), useUnmergedTree = true).assertIsDisplayed()
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobStatus("server:r1"), useUnmergedTree = true).assertTextContains("Waiting for your server", substring = true)
        rule.onNodeWithTag(app.keepfin.ui.UiTags.jobHere("server:r1")).performClick()
        rule.waitUntil(5_000) { api.calls.contains("here-instead:r1") }
    }

    @Test fun theMergedHistoryShowsWhereEachRanAndRemovesEverywhere() {
        val api = FakeServerApi(connected())
        val server = app.keepfin.server.HistoryRecord("h1", "https://e.com/1", "completed", "server", "Home server", 3_000, title = "From the server")
        val other = app.keepfin.server.HistoryRecord("h2", "https://e.com/2", "failed", "device", "Desk PC", 2_000, title = "From the PC", error = "No network")
        val mine = app.keepfin.server.HistoryRecord("h3", "https://e.com/3", "completed", "device", "Pixel", 1_000, title = "Sent by this phone")
        val rows = app.keepfin.server.HistoryMerge.rows(emptyList(), listOf(mine, other, server), setOf("h3"))
        rule.setContent { KeepfinTheme(ThemeMode.LIGHT) { androidx.compose.foundation.layout.Column { for (r in rows) HistoryRecordRow(r, onRemove = { api.removeHistory(r.record.id) }) } } }
        rule.onNodeWithTag(ServerJobTags.historyRan("h1")).assertTextEquals("on your server")
        rule.onNodeWithTag(ServerJobTags.historyRan("h2")).assertTextEquals("on Desk PC")
        rule.onNodeWithTag(ServerJobTags.historyRan("h3")).assertTextEquals("on this phone")
        rule.onNodeWithTag(ServerJobTags.historyRemove("h2")).performClick()
        assertTrue(api.calls.contains("history-remove:h2"))
    }

    @Test fun signedOutOpensTheSignInStepPrefilledAndConnectsToTheSameServer() {
        val api = FakeServerApi(connected(ServerLinkState.SignedOut))
        showPage(api)
        rule.onNodeWithTag(ServerTags.SIGN_IN_AGAIN).assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.SIGN_IN_AGAIN).performClick()
        waitFor(ServerTags.PASSWORD)
        rule.onNodeWithTag(ServerTags.BACK).assertDoesNotExist()
        rule.onNodeWithText("The server signed this phone out. Sign in again to keep your library in step.").assertIsDisplayed()
        rule.onNodeWithTag(ServerTags.PERSON).assertTextContains("Sama")
        rule.onNodeWithTag(ServerTags.CONNECT).performScrollTo().assertIsNotEnabled()
        // a refusal is said in the screen and the phone keeps its connection
        api.connectFails = ServerAccountError("The name or password is not right.")
        type(ServerTags.PASSWORD, "typo")
        // the keyboard's Go key: a tap can land while the keyboard is still sliding in
        rule.onNodeWithTag(ServerTags.PASSWORD).performImeAction()
        waitFor(ServerTags.ERROR)
        assertTrue(api.flow.value.connection != null)
        api.connectFails = null
        rule.onNodeWithTag(ServerTags.PASSWORD).performScrollTo().performTextClearance()
        type(ServerTags.PASSWORD, "secret")
        rule.onNodeWithTag(ServerTags.PASSWORD).performImeAction()
        rule.waitUntil(5_000) { api.calls.count { it.startsWith("connect:http://192.168.1.20:8080:Sama") } == 2 }
        waitFor(ServerTags.FACTS)
        assertTrue("signing in again never disconnects first", "disconnect" !in api.calls)
    }

    @Test fun removedOffersToForget() {
        val api = FakeServerApi(connected(ServerLinkState.Removed))
        showPage(api)
        waitFor(ServerTags.FORGET)
        rule.onNodeWithTag(ServerTags.FORGET).performScrollTo().assertIsDisplayed()
    }
    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int =
        onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
