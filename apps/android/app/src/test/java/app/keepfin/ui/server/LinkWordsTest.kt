package app.keepfin.ui.server

import app.keepfin.server.ServerConnectionInfo
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinkWordsTest {
    private fun at(url: String, state: ServerLinkState = ServerLinkState.Connected) =
        ServerModeState(connection = ServerConnectionInfo(listOf(url), "sama", "lib"), status = ServerStatus(state, address = url))

    @Test fun `a home address is the home server`() {
        val v = linkViewFor(at("http://192.168.1.20:8080"))
        assertEquals("Home server", v.words); assertEquals(LinkTone.Success, v.tone); assertEquals("Connected through your home network", v.detail)
    }

    @Test fun `a Tailscale address is named`() {
        for (url in listOf("http://100.101.2.3:8080", "https://box.tail1234.ts.net", "http://100.64.0.1:1", "http://100.127.255.255:1")) {
            val v = linkViewFor(at(url)); assertEquals(url, "Home server · Tailscale", v.words); assertEquals("Connected through Tailscale", v.detail)
        }
        assertFalse(isTailscaleAddress("http://100.63.0.1:80")); assertFalse(isTailscaleAddress("http://100.128.0.1:80"))
        assertTrue(isTailscaleAddress("box.ts.net"))
    }

    @Test fun `the other states`() {
        assertEquals(LinkView("Syncing…", "Syncing…", LinkTone.Accent, "syncing", "Syncing…"), linkViewFor(at("http://192.168.1.20:8080", ServerLinkState.Syncing)))
        val off = linkViewFor(at("http://192.168.1.20:8080", ServerLinkState.Offline))
        assertEquals("Server off · working on this phone", off.words); assertEquals(LinkTone.Warning, off.tone)
        assertEquals("Server off · this phone keeps working and catches up later", off.detail)
        assertEquals(LinkView("Sign in again", "The server signed this phone out. Sign in again to carry on.", LinkTone.Warning, "signedOut", "Sign in again"), linkViewFor(at("http://a:1", ServerLinkState.SignedOut)))
        assertEquals(LinkTone.Error, linkViewFor(at("http://a:1", ServerLinkState.Removed)).tone)
    }

    @Test fun `the status pill shows only what is not normal, in the phone's short words`() {
        assertEquals(null, linkViewFor(at("http://192.168.1.20:8080")).pill)
        assertEquals(null, linkViewFor(ServerModeState()).pill)
        assertEquals("Server off", linkViewFor(at("http://192.168.1.20:8080", ServerLinkState.Offline)).pill)
        assertEquals("Server paused", linkViewFor(at("http://a:1").copy(paused = true)).pill)
        assertEquals("Removed from the server", linkViewFor(at("http://a:1", ServerLinkState.Removed)).pill)
    }

    @Test fun `no connection is this phone`() {
        val v = linkViewFor(ServerModeState())
        assertEquals("This phone", v.words); assertEquals(LinkTone.None, v.tone)
    }

    @Test fun `initial and host`() {
        assertEquals("S", linkInitial(" sama")); assertEquals("Y", linkInitial(null)); assertEquals("Y", linkInitial(" "))
        assertEquals("192.168.1.20:8080", addressHost("http://192.168.1.20:8080")); assertEquals("box.ts.net", addressHost("https://box.ts.net"))
    }
}
