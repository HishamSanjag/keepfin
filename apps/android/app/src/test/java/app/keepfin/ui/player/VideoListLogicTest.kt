package app.keepfin.ui.player

import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VideoListLogicTest {
    private fun video(id: String, artist: String? = null, position: Double? = null, duration: Double? = 600.0, watched: Boolean = false, added: Long = 0, played: Long? = null) =
        LibraryItem(id = id, space = "s", uri = id, folder = "f", kind = LibraryItemKind.VIDEO, title = id, artist = artist, size = 1, modifiedAt = 0, addedAt = added,
            position = position, duration = duration, watched = watched, lastPlayedAt = played)

    @Test fun layoutFollowsTheWindowNotTheDevice() {
        assertEquals(ListLayout.SHEET, VideoListLogic.layout(360f, 780f, "panel"))
        assertEquals(ListLayout.SHEET, VideoListLogic.layout(360f, 780f, "shelf"))
        assertEquals(ListLayout.SHEET, VideoListLogic.layout(500f, 500f, "panel"))
        assertEquals(ListLayout.PANEL, VideoListLogic.layout(780f, 360f, "panel"))
        assertEquals(ListLayout.SHELF, VideoListLogic.layout(780f, 360f, "shelf"))
        // a wide-and-short split-screen window on a standing phone is a landscape layout
        assertEquals(ListLayout.PANEL, VideoListLogic.layout(360f, 300f, "panel"))
        assertEquals(ListLayout.PANEL, VideoListLogic.layout(780f, 360f, "anything else"))
    }

    @Test fun panelWidthStaysBetween260AndHalfTheWindow() {
        assertEquals(260f, VideoListLogic.clampPanelWidth(100f, 800f), 0f)
        assertEquals(340f, VideoListLogic.clampPanelWidth(340f, 800f), 0f)
        assertEquals(400f, VideoListLogic.clampPanelWidth(700f, 800f), 0f)
        assertEquals(260f, VideoListLogic.clampPanelWidth(300f, 400f), 0f)
    }

    @Test fun aDraggedSheetSettlesAtHalfFullOrCloses() {
        assertEquals(0.5f, VideoListLogic.snapSheet(0.5f)!!, 0f)
        assertEquals(0.5f, VideoListLogic.snapSheet(0.4f)!!, 0f)
        assertEquals(0.82f, VideoListLogic.snapSheet(0.7f)!!, 0f)
        assertNull(VideoListLogic.snapSheet(0.2f))
    }

    @Test fun opacityIsKeptInRangeInFivePercentSteps() {
        assertEquals(0.6f, VideoListLogic.clampOpacity(0.2f), 0f)
        assertEquals(0.95f, VideoListLogic.clampOpacity(1f), 0f)
        assertEquals(0.85f, VideoListLogic.clampOpacity(0.86f), 0f)
    }

    @Test fun thisListIsNumberedWithPlayingNextAndWatched() {
        val list = listOf(video("a", watched = true), video("b"), video("c"), video("d", position = 150.0), video("e"))
        val s = VideoListLogic.sections(list[1], list, emptyList(), emptyList())
        assertEquals(listOf(1, 2, 3, 4, 5), s.thisList.map { it.number })
        assertEquals(listOf(RowStatus.WATCHED, RowStatus.PLAYING, RowStatus.NEXT, RowStatus.NONE, RowStatus.NONE), s.thisList.map { it.status })
        assertEquals(1, s.playingIndex)
        assertNull(s.thisList[0].progress)
        assertEquals(0.25f, s.thisList[3].progress!!, 0.001f)
    }

    @Test fun aVideoOutsideTheListHasNoPlayingRow() {
        val list = listOf(video("a"), video("b"))
        val s = VideoListLogic.sections(video("z"), list, emptyList(), emptyList())
        assertEquals(-1, s.playingIndex)
        assertEquals(listOf(RowStatus.NONE, RowStatus.NONE), s.thisList.map { it.status })
    }

    @Test fun librarySectionsAreRealCappedAndLeaveOutThePlayingVideo() {
        val now = video("now", artist = "Coastal Films")
        val pool = (1..30).map { video("v$it", artist = if (it % 2 == 0) "coastal films" else "Other", added = it.toLong()) } + now
        val resumable = (1..20).map { video("r$it", position = 100.0, played = it.toLong()) } + video("now", position = 100.0, played = 99) + video("done", position = 100.0, watched = true)
        val s = VideoListLogic.sections(now, listOf(now), pool, resumable)
        assertEquals(12, s.continueWatching.size)
        assertEquals(false, s.continueWatching.any { it.id == "now" || it.id == "done" })
        assertEquals("r20", s.continueWatching.first().id)
        assertEquals(12, s.sameChannel.size)
        assertEquals(true, s.sameChannel.all { it.artist.equals("coastal films", true) })
        assertEquals("v30", s.recent.first().id)
        assertEquals(false, s.recent.any { it.id == "now" })
    }

    @Test fun emptySectionsStayEmptyAndTheSwitchesHideThem() {
        val now = video("now")
        val s = VideoListLogic.sections(now, listOf(now), emptyList(), emptyList())
        assertEquals(emptyList<LibraryItem>(), s.sameChannel)
        assertEquals(emptyList<LibraryItem>(), s.continueWatching)
        val full = VideoListLogic.sections(now, listOf(now, video("b")), listOf(video("b")), listOf(video("c", position = 100.0)))
        val shown = VideoListShow(thisList = false, continueWatching = false, sameChannel = true, recent = true).apply(full)
        assertEquals(0, shown.thisList.size)
        assertEquals(0, shown.continueWatching.size)
        assertEquals(1, shown.recent.size)
    }

    @Test fun timeLeftReadsInMinutes() {
        assertEquals("8 min left", VideoListLogic.timeLeft(video("a", position = 120.0, duration = 600.0)))
        assertNull(VideoListLogic.timeLeft(video("a", position = null)))
        assertNull(VideoListLogic.timeLeft(video("a", position = 600.0, duration = 600.0)))
    }
}
