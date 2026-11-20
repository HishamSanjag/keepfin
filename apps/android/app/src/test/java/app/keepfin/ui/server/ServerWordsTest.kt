package app.keepfin.ui.server

import app.keepfin.net.PeerHttpError
import app.keepfin.server.HTTPS_NEEDED
import app.keepfin.server.KeepRules
import app.keepfin.server.ServerAccountError
import app.keepfin.server.ServerConnectionInfo
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerStatus
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerWordsTest {
    private fun connected(state: ServerLinkState, pending: Int? = null, lastSync: Long? = null, waiting: Set<String> = emptySet(), canStream: Boolean = true) = ServerModeState(
        connection = ServerConnectionInfo(listOf("http://192.168.1.20:8080"), "Sama", "lib"),
        status = ServerStatus(state, lastSync, pending), waitingUpload = waiting, canStream = canStream,
    )

    @Test fun `the chip shows only while something needs saying`() {
        assertNull(chipFor(ServerModeState()))
        assertNull(chipFor(connected(ServerLinkState.Connected)))
        assertNull(chipFor(connected(ServerLinkState.Idle)))
        assertEquals("Server offline · working on this phone", chipFor(connected(ServerLinkState.Offline))!!.label)
        assertEquals(ChipTone.Warning, chipFor(connected(ServerLinkState.Offline))!!.tone)
        assertEquals("Syncing…", chipFor(connected(ServerLinkState.Syncing))!!.label)
        assertEquals(ChipTone.Busy, chipFor(connected(ServerLinkState.Syncing))!!.tone)
        assertEquals("Removed from the server", chipFor(connected(ServerLinkState.Removed))!!.label)
        assertEquals("Sign in to the server again", chipFor(connected(ServerLinkState.SignedOut))!!.label)
        assertEquals(ChipTone.Danger, chipFor(connected(ServerLinkState.SignedOut))!!.tone)
    }

    @Test fun `the state line counts the files still to go`() {
        assertEquals("Connected", stateLine(connected(ServerLinkState.Connected)))
        assertEquals("Connected · 1 file to go", stateLine(connected(ServerLinkState.Connected, pending = 1)))
        assertEquals("Syncing… · 12 files to go", stateLine(connected(ServerLinkState.Syncing, pending = 12)))
        assertEquals("Server offline · working on this phone", stateLine(connected(ServerLinkState.Offline)))
        assertEquals("Waiting for the server…", stateLine(connected(ServerLinkState.Idle)))
    }

    @Test fun `last synced says not yet or how long ago`() {
        assertEquals("Not yet", lastSynced(connected(ServerLinkState.Connected), 1_000_000))
        assertNotNull(lastSynced(connected(ServerLinkState.Connected, lastSync = 900_000), 1_000_000))
    }

    @Test fun `an address is checked before anything is sent`() {
        assertTrue(checkAddress("") is AddressCheck.Bad)
        assertEquals("http://192.168.1.10:8420", (checkAddress("192.168.1.10:8420") as AddressCheck.Ok).url)
        assertEquals("https://keep.example.com", (checkAddress("https://keep.example.com/") as AddressCheck.Ok).url)
        assertEquals("http://myserver.tail1234.ts.net", (checkAddress("myserver.tail1234.ts.net") as AddressCheck.Ok).url)
        assertEquals(HTTPS_NEEDED, (checkAddress("http://example.com") as AddressCheck.Bad).words)
        assertEquals(HTTPS_NEEDED, (checkAddress("8.8.8.8:8080") as AddressCheck.Bad).words)
        assertTrue((checkAddress("ftp:// nope") as AddressCheck.Bad).words.startsWith("That address does not look right"))
    }

    @Test fun `sizes stay whole when they are whole`() {
        assertEquals("20 GB", sizeText(20L * 1024 * 1024 * 1024))
        assertEquals("8.4 GB", sizeText((8.4 * 1024 * 1024 * 1024).toLong()))
        assertEquals("512 MB", sizeText(512L * 1024 * 1024))
        assertEquals("0 GB", sizeText(0))
        assertEquals("Under 1 MB", sizeText(100))
    }

    @Test fun `sign in failures are told in words`() {
        assertEquals("The name or password is not right.", connectErrorWords(PeerHttpError(401, "password", "The name or password is not right.")))
        assertEquals(HTTPS_NEEDED, connectErrorWords(ServerAccountError(HTTPS_NEEDED)))
        assertTrue(connectErrorWords(IOException("timeout")).startsWith("The server did not answer"))
    }

    @Test fun `the keep rules add and drop one thing at a time`() {
        var rules = KeepRules()
        rules = rules.with(KeepKind.Space, "s1", true).with(KeepKind.Playlist, "p1", true).with(KeepKind.Item, "i1", true)
        assertTrue(rules.has(KeepKind.Space, "s1") && rules.has(KeepKind.Playlist, "p1") && rules.has(KeepKind.Item, "i1"))
        assertEquals(listOf(KeepKind.Space to "s1", KeepKind.Playlist to "p1", KeepKind.Item to "i1"), rules.kept())
        rules = rules.with(KeepKind.Playlist, "p1", false)
        assertEquals(listOf(KeepKind.Space to "s1", KeepKind.Item to "i1"), rules.kept())
    }

    @Test fun `library rows say what the mark means`() {
        val offline = ServerMarks(connected = true, offline = true, waitingUpload = setOf("up"))
        val online = ServerMarks(connected = true, offline = false, waitingUpload = setOf("up"))
        assertEquals("On the server · plays when connected", serverRowLine(offline, "far", remote = true))
        assertEquals("On the server", serverRowLine(online, "far", remote = true))
        assertEquals("Only on this phone · sent when the server is back", serverRowLine(offline, "up", remote = false))
        assertEquals("Only on this phone · sending to the server", serverRowLine(online, "up", remote = false))
        assertNull(serverRowLine(offline, "here", remote = false))
        assertNull(serverRowLine(ServerMarks(), "far", remote = true))
    }

    @Test fun `server jobs read like other devices' jobs`() {
        assertEquals("Waiting for the server", jobStateWords("sending"))
        assertEquals("Refused", jobStateWords("refused"))
        assertEquals("Downloading", jobStateWords("downloading"))
    }
}
