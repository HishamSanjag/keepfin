package app.keepfin.server

import app.keepfin.net.PeerHttpError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class ServerAddressRulesTest {
    private fun ok(url: String) = assertTrue(url, serverAddressAllowed(url))
    private fun no(url: String) = assertFalse(url, serverAddressAllowed(url))

    @Test fun `https is allowed to any address`() {
        ok("https://example.com")
        ok("https://8.8.8.8:8443")
    }

    @Test fun `plain http is allowed to the private ranges`() {
        ok("http://10.0.0.5:8080")
        ok("http://172.16.0.1")
        ok("http://172.31.255.254")
        ok("http://192.168.1.20:8080")
        ok("http://169.254.10.10")
        ok("http://127.0.0.1:3000")
        ok("http://127.8.8.8")
        ok("http://localhost:8080")
        ok("http://[::1]:8080")
        ok("http://nas.local:8080")
    }

    @Test fun `plain http is allowed to Tailscale addresses`() {
        ok("http://100.64.0.1")
        ok("http://100.127.255.255")
        ok("http://myserver.tail1234.ts.net")
    }

    @Test fun `plain http to anything else is refused`() {
        no("http://example.com")
        no("http://8.8.8.8")
        no("http://172.15.0.1")
        no("http://172.32.0.1")
        no("http://100.63.255.255")
        no("http://100.128.0.1")
        no("http://192.169.0.1")
        no("http://11.0.0.1")
        no("http://evil-local.com")
        no("http://nas.local.example.com")
        no("not a url")
    }

    @Test fun `a request to a refused address is stopped before anything is sent`() {
        val client = ServerClient("http://example.com", "token")
        try {
            client.json("GET", "/v1/hello")
            fail("expected a refusal")
        } catch (e: PeerHttpError) {
            assertEquals(HTTPS_NEEDED, e.message)
        }
    }

    @Test fun `signing in and adding an address refuse them with the same words`() {
        val dir = java.nio.file.Files.createTempDirectory("keepfin-addr").toFile()
        val box = app.keepfin.cloud.SoftwareBox()
        val account = ServerAccount(dir, box, enroll = { u, _, _, _, _ -> Enrolled("d", "t", "p", "l", "s") })
        try {
            account.connect("http://example.com", "Phone", "me", "pw")
            fail("expected a refusal")
        } catch (e: ServerAccountError) {
            assertEquals(HTTPS_NEEDED, e.message)
        }
        account.connect("http://192.168.1.2:8080", "Phone", "me", "pw")
        try {
            account.addAddress("http://example.com")
            fail("expected a refusal")
        } catch (e: ServerAccountError) {
            assertEquals(HTTPS_NEEDED, e.message)
        }
        assertTrue(account.addAddress("https://example.com"))
    }
}
