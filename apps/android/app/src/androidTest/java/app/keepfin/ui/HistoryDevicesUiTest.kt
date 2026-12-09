package app.keepfin.ui

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import app.keepfin.JobStatus
import app.keepfin.server.HistoryRecord
import app.keepfin.server.HistoryState
import app.keepfin.ui.components.LocalStudioImageLoader
import app.keepfin.ui.server.FakeServerApi
import app.keepfin.ui.server.LocalServerApi
import app.keepfin.ui.server.ServerJobTags
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** All devices / This phone: other devices' downloads join the lists and the Failed count only while All devices is chosen. */
@RunWith(AndroidJUnit4::class)
class HistoryDevicesUiTest {
    @get:Rule val rule = createComposeRule()

    @Before fun setUp() { StudioEngine.override = null }
    @After fun tearDown() { StudioEngine.override = null }

    private val now = System.currentTimeMillis()
    private val finished = HistoryRecord("r-done", "https://example.com/a", "completed", "device", "Sama's PC", now, title = "Finished on the PC")
    private val failed = HistoryRecord("r-failed", "https://example.com/b", "failed", "device", "Sama's PC", now - 1_000, title = "Failed on the PC", error = "Not found")

    private fun devicesChoice(label: String) = rule.onNode(hasText(label) and hasAnyAncestor(hasTestTag(UiTags.HISTORY_DEVICES)))

    @Test fun thisPhoneLeavesOutOtherDevicesAndTheirFailedCount() {
        val h = Harness("library")
        val api = FakeServerApi().also { it.historyFlow.value = HistoryState(listOf(finished, failed)) }
        val here = h.engine.jobs.value.count { it.status == JobStatus.FAILED || it.status == JobStatus.CANCELLED || (it.status == JobStatus.COMPLETED && it.saveError != null) }
        fun failedPill(n: Int) = if (n > 0) "Failed · $n" else "Failed"
        h.vm.navigate(Destination.DOWNLOADS)
        h.vm.chooseDownloadsFilter(DownloadsFilter.FINISHED)
        rule.setContent { CompositionLocalProvider(LocalServerApi provides api, LocalStudioImageLoader provides h.loader) { StudioApp(h.vm) } }

        rule.waitForTag(UiTags.HISTORY_DEVICES)
        rule.scrollListTo(UiTags.QUEUE, ServerJobTags.history(finished.id))
        rule.waitForTag(ServerJobTags.history(finished.id))
        rule.onNodeWithTag(UiTags.downloadsFilter("FAILED")).assertTextEquals(failedPill(here + 1))

        devicesChoice("This phone").performClick()
        rule.waitForIdle()
        assertFalse("the PC's download is left out", rule.exists(ServerJobTags.history(finished.id)))
        rule.onNodeWithTag(UiTags.downloadsFilter("FAILED")).assertTextEquals(failedPill(here))
        // the choice stays visible, so the other devices can be brought back
        devicesChoice("All devices").performClick()
        rule.scrollListTo(UiTags.QUEUE, ServerJobTags.history(finished.id))
        rule.waitForTag(ServerJobTags.history(finished.id))
        rule.onNodeWithTag(UiTags.downloadsFilter("FAILED")).assertTextEquals(failedPill(here + 1))
    }

    @Test fun thisPhoneLeavesOutWhatRanOnTheServerToo() {
        val h = Harness("library")
        val done = app.keepfin.net.OutgoingJob("req-1", "server", "Your server", "https://example.com/s", org.json.JSONObject(), null, null, now - 5_000, now, "completed", 100.0, title = "Made on the server")
        val api = FakeServerApi().also { it.jobFlow.value = listOf(done) }
        val row = UiTags.job(app.keepfin.ui.server.ServerJobModel.idOf("req-1"))
        h.vm.navigate(Destination.DOWNLOADS)
        h.vm.chooseDownloadsFilter(DownloadsFilter.FINISHED)
        rule.setContent { CompositionLocalProvider(LocalServerApi provides api, LocalStudioImageLoader provides h.loader) { StudioApp(h.vm) } }

        // a finished server download alone is enough for the choice
        rule.waitForTag(UiTags.HISTORY_DEVICES)
        rule.scrollListTo(UiTags.QUEUE, row)
        rule.waitForTag(row)
        devicesChoice("This phone").performClick()
        rule.waitForIdle()
        assertFalse("it ran on the server, not on this phone", rule.exists(row))
        devicesChoice("All devices").performClick()
        rule.scrollListTo(UiTags.QUEUE, row)
        rule.waitForTag(row)
    }

    @Test fun noChoiceWithoutOtherDevices() {
        val h = Harness("library")
        h.vm.navigate(Destination.DOWNLOADS)
        h.vm.chooseDownloadsFilter(DownloadsFilter.FINISHED)
        rule.setContent { CompositionLocalProvider(LocalServerApi provides FakeServerApi(), LocalStudioImageLoader provides h.loader) { StudioApp(h.vm) } }
        rule.waitForTag(UiTags.DOWNLOADS_FILTERS)
        assertFalse(rule.exists(UiTags.HISTORY_DEVICES))
    }
}
