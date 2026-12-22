package app.keepfin.core.net

import kotlin.test.Test
import kotlin.test.assertEquals

class ReconnectTest {
    @Test
    fun onlyAnAwayDeviceIsTriedOftenAndOnlyWhileTheAppIsInUse() {
        assertEquals(30_000, Reconnect.maxWaitMs(refused = false, inUse = true))
        assertEquals(30 * 60_000, Reconnect.maxWaitMs(refused = true, inUse = true))
        assertEquals(30 * 60_000, Reconnect.maxWaitMs(refused = false, inUse = false))
    }
}
