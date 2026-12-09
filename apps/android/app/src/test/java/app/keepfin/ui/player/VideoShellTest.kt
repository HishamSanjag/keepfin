package app.keepfin.ui.player

import app.keepfin.ui.library.VideoRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Where the one video is shown: Full, Mini or picture-in-picture (dev-docs/plans/VIDEO-PLAYER-MINI.md). */
class VideoShellTest {
    @Test fun startsInFull() {
        val s = VideoShell()
        assertTrue(s.showsFull); assertFalse(s.showsMini)
    }

    @Test fun backFromFullMinimisesAndExpandBringsItBack() {
        val mini = VideoShell().minimise()
        assertTrue(mini.showsMini); assertFalse(mini.showsFull)
        assertEquals(VideoShell(), mini.expand())
    }

    @Test fun pictureInPictureFromMiniReturnsToMini() {
        val inPip = VideoShell().minimise().enterPip()
        // the window shows the app's video, never the bar
        assertTrue(inPip.showsFull); assertFalse(inPip.showsMini)
        assertEquals(VideoShell(mini = true), inPip.pipExpanded())
    }

    @Test fun pictureInPictureFromFullReturnsToFull() {
        assertEquals(VideoShell(), VideoShell().enterPip().pipExpanded())
    }

    @Test fun aClosedWindowLeavesTheVideoInMini() {
        assertEquals(VideoShell(mini = true), VideoShell().enterPip().pipDismissed())
        assertEquals(VideoShell(mini = true), VideoShell().minimise().enterPip().pipDismissed())
    }

    @Test fun onlyLibraryVideosGoToMini() {
        assertTrue(VideoShell.canMini(VideoRequest("a", 0L, false)))
        assertFalse(VideoShell.canMini(VideoRequest("a", 0L, false, musicVideo = true)))
        assertFalse(VideoShell.canMini(VideoRequest("a", 0L, false, fromPlayer = true)))
    }

    @Test fun theBarHoldsThePlayerOnlyWhileItIsThatVideo() {
        assertTrue(VideoShell.holdsPlayer("v", "v"))
        assertFalse(VideoShell.holdsPlayer("v", "song"))
        assertFalse(VideoShell.holdsPlayer("v", null))
    }

    @Test fun dragsNeedADistance() {
        assertFalse(VideoShell.dragMinimises(40f, 96f)); assertTrue(VideoShell.dragMinimises(96f, 96f))
        assertFalse(VideoShell.dragExpands(10f, 48f)); assertTrue(VideoShell.dragExpands(60f, 48f))
    }
}
