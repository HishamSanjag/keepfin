package app.keepfin.copies

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CopyUtilTest {
    @Test
    fun theCompanionFilesAMacLeavesAreSkipped() {
        assertTrue(skippedFile("._Song.mp3"))
        assertFalse(skippedFile("Song.mp3"))
    }
}
