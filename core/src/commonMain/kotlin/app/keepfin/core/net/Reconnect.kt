package app.keepfin.core.net

/** How long a device waits, at most, between two tries to reach a paired one. */
object Reconnect {
    /** A device that is only away is found again within half a minute, like the server. */
    const val AWAY_MAX_MS = 30_000

    /** For a device that answered and refused, for a phone nobody is looking at (its battery), and between two network scans. */
    const val SLOW_MAX_MS = 30 * 60_000

    /** [refused]: the device answered but would not talk. [inUse]: someone has the app open (always true on a PC). */
    fun maxWaitMs(refused: Boolean, inUse: Boolean): Int = if (refused || !inUse) SLOW_MAX_MS else AWAY_MAX_MS
}
