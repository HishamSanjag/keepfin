package app.keepfin.ui.server

import app.keepfin.server.HistoryRecord
import app.keepfin.server.HistoryRow
import app.keepfin.ui.library.KindFilter
import app.keepfin.ui.library.LibrarySort
import app.keepfin.ui.library.StatusFilter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** History of other devices follows the same filters and order as this phone's own rows. */
class ForeignHistoryTest {
    private fun row(id: String, title: String, state: String = "completed", at: Long, size: Long? = null, label: String? = null, ranOn: String = "Desk PC", kind: String? = null) =
        HistoryRow(HistoryRecord(id, "https://x/$id", state, "device", ranOn, at, title = title, label = label, size = size, kind = kind), "on $ranOn", false)

    private val rows = listOf(
        row("a", "Road trip", at = 300, size = 50, label = "1080p · MP4", kind = "video"),
        row("b", "Anthem", at = 200, size = 5, label = "MP3 · 320 kbps", kind = "audio"),
        row("c", "Broken clip", state = "failed", at = 100, label = "720p · MP4", kind = "video"),
        row("d", "Late show", state = "cancelled", at = 400, size = 90, ranOn = "Laptop"),
    )

    private fun ids(r: List<HistoryRow>) = r.map { it.record.id }

    @Test fun noFiltersKeepsEverythingNewestFirst() {
        assertEquals(listOf("d", "a", "b", "c"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.ANY, LibrarySort.NEWEST)))
    }

    @Test fun kindStateAndSearchApply() {
        assertEquals(listOf("b"), ids(filterForeignHistory(rows, "", KindFilter.AUDIO, StatusFilter.ANY, LibrarySort.NEWEST)))
        assertEquals(listOf("a", "c"), ids(filterForeignHistory(rows, "", KindFilter.VIDEO, StatusFilter.ANY, LibrarySort.NEWEST)))
        assertEquals(listOf("c"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.FAILED, LibrarySort.NEWEST)))
        assertEquals(listOf("d"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.CANCELLED, LibrarySort.NEWEST)))
        assertEquals(listOf("a", "b"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.COMPLETED, LibrarySort.NEWEST)))
        assertEquals(listOf("d"), ids(filterForeignHistory(rows, "laptop show", KindFilter.ALL, StatusFilter.ANY, LibrarySort.NEWEST)))
    }

    @Test fun aRecordWithoutAKindShowsOnlyUnderAll() {
        val none = rows.filter { it.record.kind == null }
        assertEquals(listOf("d"), ids(filterForeignHistory(none, "", KindFilter.ALL, StatusFilter.ANY, LibrarySort.NEWEST)))
        assertEquals(emptyList<String>(), ids(filterForeignHistory(none, "", KindFilter.VIDEO, StatusFilter.ANY, LibrarySort.NEWEST)))
        assertEquals(emptyList<String>(), ids(filterForeignHistory(none, "", KindFilter.AUDIO, StatusFilter.ANY, LibrarySort.NEWEST)))
    }

    @Test fun theKindTravelsInTheRecord() {
        val sent = HistoryRecord("x", "u", "completed", "device", "Phone", 1L, kind = "audio").json()
        assertEquals("audio", sent.getString("kind"))
        assertEquals("audio", HistoryRecord.of(sent)!!.kind)
        assertEquals(null, HistoryRecord.of(org.json.JSONObject(sent.toString()).put("kind", "weird"))!!.kind)
        assertEquals(null, HistoryRecord.of(org.json.JSONObject(sent.toString()).also { it.remove("kind") })!!.kind)
    }

    @Test fun sortsLikeTheLocalList() {
        assertEquals(listOf("c", "b", "a", "d"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.ANY, LibrarySort.OLDEST)))
        assertEquals(listOf("b", "c", "d", "a"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.ANY, LibrarySort.TITLE)))
        assertEquals(listOf("d", "a", "b", "c"), ids(filterForeignHistory(rows, "", KindFilter.ALL, StatusFilter.ANY, LibrarySort.LARGEST)))
    }

    @Test fun mergesIntoTheLocalOrder() {
        val r = rows[0]
        assertTrue(precedes(r, LibrarySort.NEWEST, 200, "", 0))
        assertFalse(precedes(r, LibrarySort.NEWEST, 400, "", 0))
        assertTrue(precedes(r, LibrarySort.OLDEST, 400, "", 0))
        assertTrue(precedes(r, LibrarySort.TITLE, 0, "Zed", 0))
        assertTrue(precedes(r, LibrarySort.LARGEST, 0, "", 10))
    }
}
