package app.keepfin.server

import app.keepfin.ui.server.PauseLeaveWords
import java.io.File
import java.io.IOException
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Test

/** A cancel the server still owes survives failures and restarts until it is accepted or the job is gone. */
class OwedCancelsTest {
    private val file = File(Files.createTempDirectory("keepfin-owed").toFile(), "owed.json")
    private var clock = 1_000L

    private fun owed() = OwedCancels(file) { clock }

    @Test fun aFailedCancelStaysOwedAndIsRetriedAfterARestart() {
        owed().add("r1")
        assertEquals(1, owed().pass { throw IOException("offline") })
        for (code in listOf(429, 500, 503)) assertEquals(1, owed().pass { code })
        assertEquals(listOf("r1"), owed().pending()) // read back from disk by a new instance
        assertEquals(0, owed().pass { 200 })
        assertEquals(emptyList<String>(), owed().pending())
    }

    @Test fun aJobTheServerNoLongerHasEndsTheDebt() {
        owed().add("r2")
        assertEquals(0, owed().pass { 404 })
    }

    @Test fun aJobThatAlreadyEndedEndsTheDebtAsOnWindows() {
        owed().add("r4")
        assertEquals(0, owed().pass { 409 })
    }

    @Test fun oneThatKeepsFailingIsNeverForgotten() {
        val o = owed()
        o.add("r3")
        clock += 30 * 24 * 60 * 60 * 1000L
        assertEquals(1, o.pass { 500 })
        assertEquals(0, o.pass { 409 }) // the job is not in a state to cancel: settled
    }

    @Test fun theNotFetchedWordsCountTheFiles() {
        assertEquals("1 file could not be fetched; the server stays connected.", PauseLeaveWords.notFetched(1))
        assertEquals("3 files could not be fetched; the server stays connected.", PauseLeaveWords.notFetched(3))
    }
}
