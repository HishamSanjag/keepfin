package app.keepfin.server

import app.keepfin.folder.writeLocalAtomic
import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

// The person's download history (plan FILES-AND-PLACES section 7): every finished, failed or cancelled download from the server and from every
// device, kept by the server, so each device shows one list. This is the phone's half: it sends its own finished downloads once each, asks for
// what is new since the last cursor, and removes a row everywhere with a tombstone. Removing history never touches a media file.

private val TERMINAL = setOf("completed", "failed", "cancelled")

/** One finished download. [where] is "server" or "device"; [ranOn] is the name of the device (or of the server). */
data class HistoryRecord(
    val id: String,
    val url: String,
    val state: String,
    val where: String,
    val ranOn: String,
    val finishedAt: Long,
    val title: String? = null,
    val picture: String? = null,
    val label: String? = null,
    val size: Long? = null,
    val error: String? = null,
    val platform: String? = null,
    val startedAt: Long? = null,
    val itemId: String? = null,
    /** video, audio or gallery; absent on records older than this field. */
    val kind: String? = null,
) {
    fun json(): JSONObject = JSONObject().put("id", id).put("url", url).put("state", state).put("where", where).put("ranOn", ranOn).put("finishedAt", finishedAt).apply {
        title?.let { put("title", it) }; picture?.let { put("picture", it) }; label?.let { put("label", it) }; size?.let { put("size", it) }
        error?.let { put("error", it) }; platform?.let { put("platform", it) }; startedAt?.let { put("startedAt", it) }; itemId?.let { put("itemId", it) }; kind?.let { put("kind", it) }
    }

    companion object {
        /** A record as the server sends it; null for a tombstone or anything that is not a finished record. */
        fun of(o: JSONObject): HistoryRecord? {
            fun s(k: String) = o.optString(k, "").takeIf { it.isNotEmpty() }
            fun n(k: String) = if (o.has(k) && !o.isNull(k)) o.optLong(k) else null
            if (o.optBoolean("removed")) return null
            val state = s("state")?.takeIf { it in TERMINAL } ?: return null
            return HistoryRecord(
                s("id") ?: return null, s("url") ?: "", state, if (s("where") == "server") "server" else "device", s("ranOn") ?: "", n("finishedAt") ?: 0L,
                s("title"), s("picture"), s("label"), n("size"), s("error"), s("platform"), n("startedAt"), s("itemId"), s("kind")?.takeIf { it == "video" || it == "audio" || it == "gallery" },
            )
        }
    }
}

/** One line of the merged history. [ran] is "on this phone", "on your server" or "on <device>"; [mine] is a row of this phone's own downloads. */
class HistoryRow(val record: HistoryRecord, val ran: String, val mine: Boolean)

object HistoryMerge {
    const val THIS_PHONE = "on this phone"
    const val YOUR_SERVER = "on your server"

    /**
     * One list, newest first. [local] are this phone's finished jobs; [server] is what the server holds; [sent] are the ids this phone sent
     * (they come back from the server as its own and are never listed twice).
     */
    fun rows(local: List<HistoryRecord>, server: List<HistoryRecord>, sent: Set<String>): List<HistoryRow> {
        val seen = HashSet<String>()
        val out = ArrayList<HistoryRow>()
        for (r in local) if (seen.add(r.id)) out += HistoryRow(r, THIS_PHONE, true)
        for (r in server) {
            if (!seen.add(r.id)) continue
            val ran = when {
                r.where == "server" -> YOUR_SERVER
                r.id in sent -> THIS_PHONE
                else -> "on " + r.ranOn.ifEmpty { "another device" }
            }
            out += HistoryRow(r, ran, r.id in sent)
        }
        return out.sortedWith(compareByDescending<HistoryRow> { it.record.finishedAt }.thenBy { it.record.id })
    }
}

/** What this phone keeps of the history: the server's records, the cursor, which of its own it sent, and removals still to tell the server. */
internal class HistoryStore(private val file: File? = null) {
    private var cursor: Long = 0
    private val records = LinkedHashMap<String, HistoryRecord>()
    /** Each id this phone sent, with the state it was sent in ("" for one sent before states were kept). */
    private val sent = LinkedHashMap<String, String>()
    private val deletes = LinkedHashSet<String>()
    private var loaded = false

    @Synchronized private fun load() {
        if (loaded) return
        loaded = true
        val o = try { JSONObject(file!!.readText(Charsets.UTF_8)) } catch (e: Exception) { return }
        cursor = o.optLong("cursor")
        o.optJSONArray("records")?.let { a -> for (i in 0 until a.length()) HistoryRecord.of(a.getJSONObject(i))?.let { records[it.id] = it } }
        val states = o.optJSONObject("sentStates")
        o.optJSONArray("sent")?.let { a -> for (i in 0 until a.length()) sent[a.getString(i)] = states?.optString(a.getString(i)).orEmpty() }
        o.optJSONArray("deletes")?.let { a -> for (i in 0 until a.length()) deletes += a.getString(i) }
    }

    @Synchronized private fun save() {
        val f = file ?: return
        f.parentFile?.mkdirs()
        val o = JSONObject().put("v", 1).put("cursor", cursor).put("records", JSONArray(records.values.map { it.json() }))
            .put("sent", JSONArray(sent.keys.toList().takeLast(5000))).put("sentStates", JSONObject(sent.entries.toList().takeLast(5000).associate { it.key to it.value }))
            .put("deletes", JSONArray(deletes.toList()))
        writeLocalAtomic(f, o.toString().toByteArray(Charsets.UTF_8))
    }

    @Synchronized fun cursor(): Long { load(); return cursor }
    @Synchronized fun records(): List<HistoryRecord> { load(); return records.values.toList() }
    @Synchronized fun sent(): Set<String> { load(); return sent.keys.toSet() }
    @Synchronized fun pendingDeletes(): List<String> { load(); return deletes.toList() }

    /**
     * What the server answered to `history?since`: new records, and tombstones as `{id, removed: true}`. Returns the ones removed on another
     * device that this phone holds a row for: its own downloads, and [owns] (server downloads it asked for).
     */
    @Synchronized fun applyPull(cursor: Long, rows: JSONArray, owns: (String) -> Boolean = { false }): List<String> {
        load()
        val ownGone = ArrayList<String>()
        for (i in 0 until rows.length()) {
            val o = rows.optJSONObject(i) ?: continue
            val id = o.optString("id")
            if (o.optBoolean("removed")) {
                records.remove(id)
                // removed on another device: this phone's own row goes too (never its file)
                if ((id in sent || owns(id)) && id !in deletes) ownGone += id
                continue
            }
            if (id in deletes) continue // removed here; the server is told
            HistoryRecord.of(o)?.let { records[it.id] = it }
        }
        this.cursor = cursor
        save()
        return ownGone
    }

    /** Finished local downloads the server has not been given yet. */
    @Synchronized fun unsent(local: List<HistoryRecord>): List<HistoryRecord> { load(); return local.filter { !alreadySent(sent[it.id], it) && it.id !in deletes } }

    /** Sent in this state, and with its item when it has one now; "completed:item" also covers a record that lost its item since. */
    private fun alreadySent(stored: String?, r: HistoryRecord) = stored == sentKey(r) || stored == r.state + ":item"

    /** The records went with their state; one whose state changes later (failed, then completed after Retry) is sent again. */
    @Synchronized fun markSent(batch: Collection<HistoryRecord>) { load(); for (r in batch) sent[r.id] = sentKey(r); save() }

    /** "Remove from history" on any row: it goes at once here and is told to the server. */
    @Synchronized fun remove(id: String) { load(); records.remove(id); deletes += id; save() }

    @Synchronized fun deleted(id: String) { load(); deletes -= id; save() }

    @Synchronized fun clear() { loaded = true; cursor = 0; records.clear(); sent.clear(); deletes.clear(); file?.delete() }
}

/** What was sent of a record: its state, plus ":item" once its library item was named (a completed record is sent once more when it becomes known). */
internal fun sentKey(r: HistoryRecord) = r.state + if (r.itemId != null) ":item" else ""

/** One pass of the history against the server: send what is new, tell it what was removed, ask for what changed. Each failure throws; the next pass starts over. */
internal object HistorySync {
    fun run(client: PeerHttp, store: HistoryStore, local: List<HistoryRecord>, cancelled: () -> Boolean = { false }, owns: (String) -> Boolean = { false }, removeOwn: (List<String>) -> Unit = {}): Boolean {
        val fresh = store.unsent(local)
        if (fresh.isNotEmpty()) {
            for (batch in fresh.chunked(100)) {
                if (cancelled()) return false
                client.json("POST", "/v1/history", JSONObject().put("records", JSONArray(batch.map { it.json() })), timeoutMs = 30_000)
                store.markSent(batch)
            }
        }
        for (id in store.pendingDeletes()) {
            if (cancelled()) return false
            try {
                client.request("DELETE", "/v1/history/" + java.net.URLEncoder.encode(id, "UTF-8"), timeoutMs = 15_000).use { }
            } catch (e: PeerHttpError) {
                if (e.status != 404) throw e
            }
            store.deleted(id)
        }
        var changed = fresh.isNotEmpty()
        repeat(10) {
            if (cancelled()) return changed
            val answer = client.json("GET", "/v1/history?since=${store.cursor()}", timeoutMs = 20_000)
            val rows = answer.optJSONArray("records") ?: JSONArray()
            val next = answer.optLong("cursor", store.cursor())
            if (rows.length() == 0) { if (next != store.cursor()) store.applyPull(next, rows, owns).also { if (it.isNotEmpty()) removeOwn(it) }; return changed }
            store.applyPull(next, rows, owns).also { if (it.isNotEmpty()) removeOwn(it) }
            changed = true
        }
        return changed
    }
}

/** When this phone noticed each failed or stopped download end, kept once so a record's time never changes between passes (a finished one has its own time). */
internal class EndTimes(private val file: File, private val now: () -> Long = System::currentTimeMillis) {
    private val times = LinkedHashMap<String, Long>()
    private var loaded = false

    @Synchronized fun of(id: String, completedAt: Long?): Long {
        if (completedAt != null) return completedAt
        if (!loaded) {
            loaded = true
            val o = try { JSONObject(file.readText(Charsets.UTF_8)) } catch (e: Exception) { JSONObject() }
            for (k in o.keys()) times[k] = o.optLong(k)
        }
        times[id]?.let { return it }
        val at = now()
        times[id] = at
        while (times.size > 2000) times.remove(times.keys.first())
        val o = JSONObject()
        for ((k, v) in times) o.put(k, v)
        try { file.parentFile?.mkdirs(); writeLocalAtomic(file, o.toString().toByteArray(Charsets.UTF_8)) } catch (e: Exception) { /* kept in memory; written on the next change */ }
        return at
    }
}
