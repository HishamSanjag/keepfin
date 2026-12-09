package app.keepfin.ui.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AdvancedLogicTest {
    @Test fun frameTimeUsesTheVideosRateOrThirty() {
        assertEquals("01:24.18", FrameTime.format(84_600, 30f))
        assertEquals("00:00.00", FrameTime.format(0, 25f))
        assertEquals("00:01.12", FrameTime.format(1_500, 25f))
        assertEquals("00:00.15", FrameTime.format(500, -1f))
        assertEquals("00:00.15", FrameTime.format(500, Float.NaN))
        assertEquals("1:02:03.00", FrameTime.format(3_723_000, 24f))
        assertEquals("00:00.00", FrameTime.format(-50, 30f))
    }

    @Test fun eachStepLandsOnTheNextFrameAndTheTimeShowsIt() {
        // at 30 fps a frame is 33.3 ms: steps of whole 33 ms stalled on frame 0 and drifted
        var at = 0L
        for (frame in 1..90) {
            at = FrameTime.step(at, 1, 30f)
            assertEquals("frame $frame", "00:%02d.%02d".format(frame / 30, frame % 30), FrameTime.format(at, 30f))
        }
        assertEquals(3_000L, at)
        for (frame in 89 downTo 0) at = FrameTime.step(at, -1, 30f)
        assertEquals("00:00.00", FrameTime.format(at, 30f))
        assertEquals(0L, FrameTime.step(0, -1, 30f))
        assertEquals("00:00.01", FrameTime.format(FrameTime.step(0, 1, 24f), 24f))
        assertEquals("00:00.01", FrameTime.format(FrameTime.step(0, 1, 0f), 0f))
    }

    @Test fun timesParseFromMinutesSecondsHoursAndFrames() {
        assertEquals(90_000L, FrameTime.parse("1:30", 30f))
        assertEquals(90_000L, FrameTime.parse("90", 30f))
        assertEquals(3_723_000L, FrameTime.parse("1:02:03", 30f))
        assertEquals(90_400L, FrameTime.parse("1:30.12", 30f))
        assertEquals(90_500L, FrameTime.parse(" 1:30.15 ", 30f))
    }

    @Test fun badTimesAreRejected() {
        listOf("", "abc", "1:75", "1:2:3:4", "1::3", "1:30.", "1.2.3", "-5").forEach { assertNull(it, FrameTime.parse(it, 30f)) }
    }

    @Test fun loopBNeedsAnEarlierA() {
        val none = LoopAB()
        assertEquals(none, none.withB(5_000))
        val a = none.withA(2_000)
        assertFalse(a.active)
        assertEquals(a, a.withB(2_000))
        assertEquals(a, a.withB(1_000))
        val ab = a.withB(9_000)
        assertTrue(ab.active)
        assertEquals(2_000L to 9_000L, ab.a to ab.b)
    }

    @Test fun movingAAfterBDropsB() {
        val ab = LoopAB(2_000, 9_000)
        assertEquals(LoopAB(3_000, 9_000), ab.withA(3_000))
        assertEquals(LoopAB(9_500, -1), ab.withA(9_500))
        assertEquals(LoopAB(), ab.cleared())
    }

    @Test fun theLoopJumpsBackOnlyAtB() {
        val ab = LoopAB(2_000, 9_000)
        assertNull(ab.jumpFor(8_999))
        assertEquals(2_000L, ab.jumpFor(9_000))
        assertNull(LoopAB(2_000, -1).jumpFor(50_000))
        assertNull(LoopAB().jumpFor(50_000))
    }

    @Test fun fineSpeedSnapsToFiveHundredths() {
        assertEquals(0.25f, FineSpeed.snap(0.1f), 0f)
        assertEquals(3f, FineSpeed.snap(4f), 0f)
        assertEquals(1.35f, FineSpeed.snap(1.34f), 0.0001f)
    }
}
