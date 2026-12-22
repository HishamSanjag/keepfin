package app.keepfin.net

import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** How long the phone waits before it tries an away device again, and how often it scans the network for one. */
class ReconnectWaitTest {
    private val dir = tempDir()
    private var link: PeerLink? = null
    private val tries = AtomicInteger()
    private val scans = AtomicInteger()

    @After fun tearDown() {
        link?.stop()
        dir.deleteRecursively()
    }

    /** A link to a device nobody knows an address for: every try goes straight to the network scan. */
    private fun away(inUse: Boolean): PeerLink {
        val peers = PeerStore.open(dir)
        val other = SoftIdentity("Away")
        peers.put(Peer(other.deviceId, "", "Away", "windows", 1, 1, emptyList()))
        val deps = LinkDeps(
            identity = { SoftIdentity("Phone") }, peers = peers, peerId = other.deviceId, libraries = { emptyList() }, hints = { emptyList() },
            lookup = { scans.incrementAndGet(); emptyList() }, now = System::currentTimeMillis, changed = {}, backoffMinMs = 60_000,
            inUse = { inUse }, unreachable = { tries.incrementAndGet() },
        )
        return PeerLink(deps).also { link = it; it.start() }
    }

    private fun waited(attempt: Int): Long {
        val end = System.nanoTime() + 10_000_000_000L
        while ((tries.get() < attempt || link!!.nextDelayMs == 0L) && System.nanoTime() < end) Thread.sleep(5)
        assertEquals(attempt, tries.get())
        return link!!.nextDelayMs
    }

    @Test fun anAwayDeviceIsTriedEveryHalfMinuteWhileTheAppIsOpen() {
        val l = away(inUse = true)
        assertEquals(30_000L, waited(1))
        assertEquals(1, scans.get())
        l.kick() // the network changed: tried, and looked for, at once
        waited(2)
        assertEquals(2, scans.get())
    }

    @Test fun inTheBackgroundTheWaitsStayLong() {
        away(inUse = false)
        assertTrue(waited(1) > 30_000L)
    }
}
