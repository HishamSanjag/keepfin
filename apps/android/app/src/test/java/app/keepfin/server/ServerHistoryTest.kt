package app.keepfin.server

import app.keepfin.net.OutgoingJob
import app.keepfin.ui.server.ServerStages
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerHistoryTest {
    private fun rec(id: String, at: Long, where: String = "device", ranOn: String = "Pixel", state: String = "completed") = HistoryRecord(id, "https://e.com/$id", state, where, ranOn, at, title = "T$id")

    @Test fun `one list newest first, the phone's own sent rows listed once, each with where it ran`() {
        val local = listOf(rec("a", 50), rec("b", 10))
        val server = listOf(rec("a", 50), rec("c", 40, where = "server", ranOn = "Home"), rec("d", 30, ranOn = "Desk PC"), rec("b", 10), rec("e", 20, ranOn = "Pixel"))
        val rows = HistoryMerge.rows(local, server, sent = setOf("a", "b", "e"))
        assertEquals(listOf("a", "c", "d", "e", "b"), rows.map { it.record.id })
        assertEquals(listOf("on this phone", "on your server", "on Desk PC", "on this phone", "on this phone"), rows.map { it.ran })
        assertEquals(listOf(true, false, false, true, true), rows.map { it.mine })
    }

    @Test fun `a tombstone removes the row and a removal made here is told to the server once`() {
        val store = HistoryStore()
        store.applyPull(2, JSONArray().put(rec("a", 1).json()).put(rec("b", 2).json()))
        assertEquals(listOf("a", "b"), store.records().map { it.id })
        store.applyPull(3, JSONArray().put(JSONObject().put("id", "a").put("removed", true)))
        assertEquals(listOf("b"), store.records().map { it.id })
        store.remove("b")
        assertTrue(store.records().isEmpty())
        assertEquals(listOf("b"), store.pendingDeletes())
        // the server still lists it until it hears: it does not come back
        store.applyPull(4, JSONArray().put(rec("b", 2).json()))
        assertTrue(store.records().isEmpty())
        store.deleted("b")
        assertTrue(store.pendingDeletes().isEmpty())
    }

    @Test fun `each finished download is sent once and a removed one is never sent`() {
        val store = HistoryStore()
        val local = listOf(rec("a", 1), rec("b", 2))
        assertEquals(listOf("a", "b"), store.unsent(local).map { it.id })
        store.markSent(listOf(rec("a", 1)))
        assertEquals(listOf("b"), store.unsent(local).map { it.id })
        store.remove("b")
        assertTrue(store.unsent(local).isEmpty())
    }

    @Test fun `the history survives a restart`() {
        val f = File.createTempFile("history", ".json")
        HistoryStore(f).apply { applyPull(5, JSONArray().put(rec("a", 1).json())); markSent(listOf(rec("x", 1))); remove("gone") }
        val again = HistoryStore(f)
        assertEquals(5, again.cursor()); assertEquals(listOf("a"), again.records().map { it.id }); assertEquals(setOf("x"), again.sent()); assertEquals(listOf("gone"), again.pendingDeletes())
        f.delete()
    }

    @Test fun `a download whose end state changed is sent again, the same state is not`() {
        val store = HistoryStore()
        val failed = rec("a", 1, state = "failed")
        store.markSent(listOf(failed))
        assertTrue(store.unsent(listOf(failed)).isEmpty())
        assertEquals(listOf("a"), store.unsent(listOf(rec("a", 5, state = "completed"))).map { it.id }) // Retry worked
        store.markSent(listOf(rec("a", 5, state = "completed")))
        assertTrue(store.unsent(listOf(rec("a", 5, state = "completed"))).isEmpty())
    }

    @Test fun `a removal made elsewhere of this phone's own download is reported so its row goes, never one it did not send`() {
        val store = HistoryStore()
        store.markSent(listOf(rec("mine", 1)))
        val gone = store.applyPull(2, JSONArray().put(JSONObject().put("id", "mine").put("removed", true)).put(JSONObject().put("id", "other").put("removed", true)))
        assertEquals(listOf("mine"), gone)
        store.remove("mine2")
        store.markSent(listOf(rec("mine2", 1)))
        assertTrue(store.applyPull(3, JSONArray().put(JSONObject().put("id", "mine2").put("removed", true))).isEmpty()) // removed here: nothing to do
        // a server download this phone asked for: its record was never sent from here, but its row is this phone's too
        assertEquals(listOf("asked"), store.applyPull(4, JSONArray().put(JSONObject().put("id", "asked").put("removed", true)).put(JSONObject().put("id", "other2").put("removed", true))) { it == "asked" })
    }

    @Test fun `a completed download is sent once more when its item becomes known, then never again`() {
        val store = HistoryStore()
        val bare = rec("a", 5)
        val named = HistoryRecord("a", "https://e.com/a", "completed", "device", "Pixel", 5, title = "Ta", itemId = "item-1", picture = "item:item-1")
        store.markSent(listOf(bare))
        assertTrue(store.unsent(listOf(bare)).isEmpty())
        assertEquals(listOf("a"), store.unsent(listOf(named)).map { it.id })
        store.markSent(listOf(named))
        assertTrue(store.unsent(listOf(named)).isEmpty())
        assertTrue(store.unsent(listOf(bare)).isEmpty()) // never again
    }

    @Test fun `the moment an end was noticed is kept once`() {
        val f = File.createTempFile("ends", ".json")
        var clock = 100L
        assertEquals(100L, EndTimes(f) { clock }.of("j", null))
        clock = 900L
        assertEquals(100L, EndTimes(f) { clock }.of("j", null)) // the same after a restart
        assertEquals(7L, EndTimes(f) { clock }.of("done", 7L)) // a finished one has its own time
    }

    @Test fun `only a request id is asked for a picture`() {
        assertTrue(isRequestId("0b1f6c1e-8d5a-4a43-9a53-0123456789ab"))
        assertFalse(isRequestId("../../x"))
        assertFalse(isRequestId(""))
    }

    @Test fun `a record from the server needs a finished state, a tombstone is not a record`() {
        assertNull(HistoryRecord.of(JSONObject().put("id", "a").put("removed", true)))
        assertNull(HistoryRecord.of(JSONObject().put("id", "a").put("state", "downloading").put("url", "u")))
        assertEquals("server", HistoryRecord.of(JSONObject().put("id", "a").put("state", "failed").put("where", "server").put("ranOn", "Home").put("finishedAt", 9))!!.where)
    }

    private fun job(state: String, percent: Double = 0.0) = OutgoingJob("r", "server", "Server", "u", JSONObject(), null, null, 1, 1, state, percent = percent)

    @Test fun `a server row goes through its stages and says it waits when the server is off`() {
        val x = ServerJobExtra(itemId = "i")
        assertEquals("Downloading · 42%", ServerStages.of(job("downloading", 42.0), x, true, null, false).line)
        assertEquals(listOf("pause", "cancel"), ServerStages.of(job("downloading", 42.0), x, true, null, false).actions)
        assertEquals(listOf("resume", "cancel"), ServerStages.of(job("paused"), x, true, null, false).actions)
        assertEquals(listOf("retry"), ServerStages.of(job("failed"), x, true, null, false).actions)
        assertEquals("Coming to this phone · 30%", ServerStages.of(job("completed", 100.0), x, true, 30, false).line)
        assertEquals("Coming to this phone", ServerStages.of(job("completed", 100.0), x, true, -1, false).line)
        assertEquals("Saved", ServerStages.of(job("completed", 100.0), x, true, null, true).line)
        assertEquals(listOf("open", "show"), ServerStages.of(job("completed", 100.0), x, true, null, true).actions)
        assertEquals("Waiting for your server", ServerStages.of(job("downloading", 42.0), x, false, null, false).line)
        assertEquals(listOf("here"), ServerStages.of(job("downloading", 42.0), x, false, null, false).actions)
        assertFalse(ServerStages.of(job("completed", 100.0), x, false, null, true).line == "Waiting for your server")
    }
}
