package app.keepfin.server

import app.keepfin.cloud.SoftwareBox
import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerAccountTest {
    private val dir: File = Files.createTempDirectory("keepfin-server").toFile()
    private val enrolled = Enrolled("dev1", "TOKEN-VALUE-1234567890", "p1", "lib1", "srv1")

    private fun account(box: SoftwareBox = SoftwareBox(), enroll: (String, String, String, String, String) -> Enrolled = { _, _, _, _, _ -> enrolled }) = ServerAccount(dir, box, enroll = enroll)

    @Test fun `connecting keeps the connection and never the token in plain text`() {
        val a = account()
        val c = a.connect("192.168.1.20:8080", "Pixel", "Sama", "pw")
        assertEquals(listOf("http://192.168.1.20:8080"), c.urls)
        assertEquals("lib1", c.libraryId)
        val file = File(dir, "server.json").readText()
        assertFalse(file.contains("TOKEN-VALUE"))
        assertFalse(file.contains("pw\""))
        assertEquals("TOKEN-VALUE-1234567890", a.token())
        assertEquals("Sama", a.connection()!!.personName)
    }

    @Test fun `the connection survives a restart`() {
        val box = SoftwareBox()
        account(box).connect("http://host.local:8080", "Pixel", "Sama", "pw")
        val again = account(box)
        assertEquals("srv1", again.connection()!!.serverId)
        assertEquals("TOKEN-VALUE-1234567890", again.token())
    }

    @Test fun `a token the Keystore cannot read means sign in again, not a crash`() {
        account().connect("http://host.local:8080", "Pixel", "Sama", "pw")
        assertNull(account(SoftwareBox()).token()) // another key
    }

    @Test fun `a phone that cannot keep the sign-in safe does not connect`() {
        val e = assertThrows(ServerAccountError::class.java) { account(SoftwareBox(availableFlag = false)).connect("http://host.local", "Pixel", "Sama", "pw") }
        assertTrue(e.message!!.contains("cannot keep the sign-in safe"))
        assertFalse(File(dir, "server.json").exists())
    }

    @Test fun `a bad address is refused before anything is sent`() {
        var called = false
        val a = account { _, _, _, _, _ -> called = true; enrolled }
        assertThrows(ServerAccountError::class.java) { a.connect("ftp://nope", "Pixel", "Sama", "pw") }
        assertFalse(called)
    }

    @Test fun `addresses are kept as a list, the one that answered goes first`() {
        val a = account()
        a.connect("http://192.168.1.20:8080", "Pixel", "Sama", "pw")
        assertTrue(a.addAddress("keep.tailnet.ts.net:8080"))
        assertTrue(a.addAddress("http://192.168.1.20:8080")) // already there
        assertEquals(listOf("http://192.168.1.20:8080", "http://keep.tailnet.ts.net:8080"), a.connection()!!.urls)
        a.prefer("http://keep.tailnet.ts.net:8080")
        assertEquals("http://keep.tailnet.ts.net:8080", a.connection()!!.urls.first())
        a.removeAddress("http://keep.tailnet.ts.net:8080")
        a.removeAddress("http://192.168.1.20:8080") // the last one stays
        assertEquals(listOf("http://192.168.1.20:8080"), a.connection()!!.urls)
        assertEquals("TOKEN-VALUE-1234567890", a.token()) // the token is untouched by address changes
    }

    @Test fun `disconnecting forgets the server`() {
        val a = account()
        a.connect("http://host.local:8080", "Pixel", "Sama", "pw")
        a.disconnect()
        assertNull(a.connection())
        assertNull(a.token())
    }
}
