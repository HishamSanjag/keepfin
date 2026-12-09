package app.keepfin.server

import app.keepfin.folder.writeLocalAtomic
import java.io.File
import org.json.JSONObject

/**
 * Cancels the server still owes after "Download on this phone instead": the phone now has the download, so the server's copy must stop.
 * A cancel that could not be made (offline, busy, an error) is kept on disk and made again on the next pass, until the server accepts it
 * or says the job is gone or has ended. One that keeps failing is never forgotten while the server could still be downloading.
 */
internal class OwedCancels(private val file: File, private val now: () -> Long = System::currentTimeMillis) {
    private val owed = LinkedHashMap<String, Long>()
    private var loaded = false

    @Synchronized private fun load() {
        if (loaded) return
        loaded = true
        val o = try { JSONObject(file.readText(Charsets.UTF_8)) } catch (e: Exception) { return }
        for (k in o.keys()) owed[k] = o.optLong(k)
    }

    @Synchronized private fun save() {
        if (owed.isEmpty()) { file.delete(); return }
        val o = JSONObject()
        for ((k, v) in owed) o.put(k, v)
        writeLocalAtomic(file, o.toString().toByteArray(Charsets.UTF_8))
    }

    @Synchronized fun add(requestId: String) { load(); owed[requestId] = now(); save() }

    @Synchronized fun pending(): List<String> { load(); return owed.keys.toList() }

    @Synchronized fun clear() { load(); owed.clear(); save() }

    /** Makes each owed cancel with [send] (the HTTP status, or a thrown IOException when the server cannot be reached); returns how many are still owed. */
    @Synchronized fun pass(send: (String) -> Int): Int {
        load()
        for (id in owed.keys.toList()) {
            val code = try { send(id) } catch (e: java.io.IOException) { null }
            // accepted, the server no longer has the job (404), or it cannot change any more because it ended (409): nothing more is owed (as on Windows)
            if ((code != null && code in 200..299) || code == 404 || code == 409) owed.remove(id)
        }
        save()
        return owed.size
    }

}
