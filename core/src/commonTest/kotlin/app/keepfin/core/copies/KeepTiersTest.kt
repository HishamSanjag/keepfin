package app.keepfin.core.copies

import app.keepfin.core.sync.A
import app.keepfin.core.sync.JArr
import app.keepfin.core.sync.JNum
import app.keepfin.core.sync.JStr
import app.keepfin.core.sync.PLACE
import app.keepfin.core.sync.jObj
import app.keepfin.core.sync.logOf
import app.keepfin.core.sync.op
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class KeepTiersTest {
    private val replica = "99999999-9999-9999-9999-999999999999"
    private val now = 1_000_000_000_000L
    private val day = 86_400_000L
    private fun id(n: Int) = "00000000-0000-0000-0000-" + n.toString().padStart(12, '0')

    private fun item(n: Int, size: Long, playedDaysAgo: Int? = null): List<app.keepfin.core.sync.Op> {
        val base = n * 10
        val ops = arrayListOf(
            op(A, base.toLong(), base.toLong(), "item.add", "item" to JStr(id(n))),
            op(A, base + 1L, base + 1L, "item.place", "item" to JStr(id(n)), "place" to JStr(replica), "path" to JStr("Music/S$n.mp3")),
            op(A, base + 2L, base + 2L, "item.revise", "item" to JStr(id(n)), "content" to JStr(sha(n)), "size" to JNum(size), "parents" to JArr(emptyList())),
        )
        if (playedDaysAgo != null)
            ops.add(op(A, base + 3L, base + 3L, "item.set", "item" to JStr(id(n)), "field" to JStr("lastPlayedAt"), "value" to JNum(now - playedDaysAgo * day)))
        return ops
    }

    private fun fav(n: Int, i: Int) = op(A, 5000L + n, 5000L + n, "set.add", "set" to JStr("favourites"), "element" to JStr(id(i)))

    private fun ids(s: DesiredSet) = s.entries.map { it.itemId }.distinct().sorted()

    @Test
    fun oldHoldsRegistersStillRead() {
        val ops = listOf(
            op(A, 1, 1, "place.set", "place" to JStr(PLACE), "field" to JStr("mode"), "value" to JStr("backup")),
            op(A, 2, 2, "place.set", "place" to JStr(PLACE), "field" to JStr("holds"), "value" to jObj("spaces" to JArr(listOf(JStr("music"))))),
        )
        val h = placeConfigOf(logOf(ops).state, PLACE)!!.holds
        assertEquals(Holds(spaces = setOf("music")), h)
        assertTrue(h.items.isEmpty())
        assertNull(h.auto)
        val ops2 = listOf(
            op(A, 1, 1, "place.set", "place" to JStr(PLACE), "field" to JStr("mode"), "value" to JStr("backup")),
            op(A, 2, 2, "place.set", "place" to JStr(PLACE), "field" to JStr("holds"), "value" to jObj("items" to JArr(listOf(JStr("a"))), "auto" to jObj("capBytes" to JNum(500), "sinceDays" to JNum(30)))),
        )
        val h2 = placeConfigOf(logOf(ops2).state, PLACE)!!.holds
        assertEquals(setOf("a"), h2.items)
        assertEquals(AutoKeep(500, 30), h2.auto)
    }

    @Test
    fun itemsMarkedAlwaysAreDesiredAsAlways() {
        val state = logOf(item(1, 10) + item(2, 10)).state
        val set = desiredSetFrom(state, replica, Holds(items = setOf(id(2))))
        assertEquals(listOf(id(2)), ids(set))
        assertTrue(set.entries.all { it.tier == Tier.Always })
    }

    @Test
    fun autoOrdersDeviceDownloadsThenFavouritesThenRecentPlaysNewestFirst() {
        val state = logOf(item(1, 10, 5) + item(2, 10, 1) + item(3, 10) + item(4, 10) + item(5, 10, 400) + listOf(fav(1, 3))).state
        val holds = Holds(auto = AutoKeep(1000, 30))
        val set = desiredSetFrom(state, replica, holds, downloadedHere = setOf(id(4)), nowMs = now)
        assertEquals(listOf(id(1), id(2), id(3), id(4)), ids(set)) // 5 played too long ago
        assertTrue(set.entries.all { it.tier == Tier.Auto })
        val picks = autoPicks(
            listOf(KeepCandidate("p", 1, false, now - day), KeepCandidate("q", 1, false, now - 2 * day), KeepCandidate("f", 1, true, null), KeepCandidate("d", 1, false, null)),
            emptySet(), setOf("d"), AutoKeep(100, 30), now,
        )
        assertEquals(listOf("d", "f", "p", "q"), picks)
    }

    @Test
    fun theCapHoldsExactlyAtTheBoundaryAndAlwaysIsNotCountedTwice() {
        val state = logOf(item(1, 40, 1) + item(2, 60, 2) + item(3, 1, 3) + item(4, 500)).state
        val at = desiredSetFrom(state, replica, Holds(items = setOf(id(4)), auto = AutoKeep(100, 30)), nowMs = now)
        assertEquals(listOf(id(1), id(2), id(4)), ids(at)) // 40 + 60 = 100 fits; 1 more does not; 500 is Always and uncounted
        assertEquals(Tier.Always, at.entries.first { it.itemId == id(4) }.tier)
        val under = desiredSetFrom(state, replica, Holds(auto = AutoKeep(99, 30)), nowMs = now)
        assertEquals(listOf(id(1), id(3)), ids(under)) // 60 would exceed, the smaller later one still fits
    }

    @Test
    fun companionsCountWithTheirItem() {
        val ops = item(1, 40, 1) + listOf(
            op(A, 100, 100, "item.set", "item" to JStr(id(1)), "field" to JStr(companionField(".lrc")), "value" to companionValue(sha(99), 20)),
        ) + item(2, 30, 2)
        val state = logOf(ops).state
        val set = desiredSetFrom(state, replica, Holds(auto = AutoKeep(60, 30)), nowMs = now)
        assertEquals(listOf(id(1)), ids(set)) // 40 + 20 = 60 fills the cap
        assertTrue(set.entries.any { it.path == "Music/S1.lrc" && it.tier == Tier.Auto })
    }

    @Test
    fun evictionTakesLeastRecentlyPlayedAutoFilesTheServerConfirms() {
        fun f(n: Int, tier: Tier, played: Long?) = KeptFile("p$n", id(n), sha(n), 10, tier, played)
        val files = listOf(f(1, Tier.Auto, 300), f(2, Tier.Auto, 100), f(3, Tier.Auto, 200), f(4, Tier.Always, 1), f(5, Tier.Auto, 50))
        val confirmed = setOf(sha(1), sha(2), sha(3), sha(4))
        // auto total 40, cap 20: remove 2 files; 5 is oldest but only this device has it
        assertEquals(listOf("p2", "p3"), evictionOrder(files, 20, confirmed).map { it.path })
        assertEquals(emptyList(), evictionOrder(files, 40, confirmed))
        assertEquals(listOf("p2", "p3", "p1"), evictionOrder(files, 0, confirmed).map { it.path }) // never always, never unconfirmed
    }
}
