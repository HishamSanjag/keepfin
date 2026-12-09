package app.keepfin.server

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerArtTest {
    @Test fun `what the server lacks goes up and what the phone lacks comes down`() {
        val plan = planArt(server = setOf("a.jpg", "b.png"), here = setOf("b.png", "c.webp"))
        assertEquals(listOf("c.webp"), plan.up)
        assertEquals(listOf("a.jpg"), plan.down)
    }

    @Test fun `names that are not pictures or try to leave the folder are ignored`() {
        val plan = planArt(server = setOf("../x.jpg", "notes.txt", "ok.jpg"), here = setOf("a/b.jpg", ".hidden.jpg", "x.tmp"))
        assertTrue(plan.up.isEmpty())
        assertEquals(listOf("ok.jpg"), plan.down)
    }

    @Test fun `a real picture is preferred over a video frame stand-in`() {
        assertEquals("a.jpg", pickArt(listOf("a.frame.jpg", "a.jpg", "b.frame.png"), "a"))
        assertEquals("b.frame.png", pickArt(listOf("a.jpg", "b.frame.png"), "b"))
        assertEquals(null, pickArt(listOf("a.jpg"), "c"))
        assertEquals(mapOf("a" to "a.png", "b" to "b.frame.jpg"), app.keepfin.ui.components.folderArtNames(listOf("a.frame.jpg", "a.png", "b.frame.jpg")))
    }

    @Test fun `a frame is not moved when the other side already has the real picture`() {
        val down = planArt(server = setOf("a.frame.jpg", "b.frame.jpg"), here = setOf("a.png"))
        assertEquals(listOf("b.frame.jpg"), down.down)
        val up = planArt(server = setOf("a.jpg"), here = setOf("a.frame.jpg", "b.frame.jpg"))
        assertEquals(listOf("b.frame.jpg"), up.up)
        assertEquals(listOf<String>(), up.down.filter { it.endsWith(".frame.jpg") })
        // the real one still comes down over a local stand-in
        assertEquals(listOf("a.jpg"), planArt(server = setOf("a.jpg"), here = setOf("a.frame.jpg")).down)
    }

    @Test fun `only jpeg png and webp bytes count as a picture`() {
        val pad = ByteArray(14)
        assertTrue(looksLikePicture(byteArrayOf(0xFF.toByte(), 0xD8.toByte()) + pad))
        assertTrue(looksLikePicture(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47) + pad))
        assertFalse(looksLikePicture("plain text that is long enough".toByteArray()))
        assertFalse(looksLikePicture(ByteArray(3)))
    }
}
