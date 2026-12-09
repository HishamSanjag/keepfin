package app.keepfin.server

import app.keepfin.net.PeerHttp
import org.json.JSONObject

/** One backup the server makes of this person's library: [lastRun] is when it last ran and [files] how many it holds (sent only for the person's own backup after it ran). */
data class ServerBackup(val id: String, val mirror: Boolean, val lastRun: Long? = null, val problem: Boolean = false, val running: Boolean = false, val files: Long? = null)

/** The server's backups that hold this person's library, for the Where list: the answer has no folders, only their state. */
object ServerBackups {
    /** Reads the answer of `/api/v1/me/backups`; null when it is not the expected shape (the known list stays). */
    fun parse(text: String): List<ServerBackup>? {
        val rows = try { JSONObject(text).optJSONArray("backups") } catch (e: Exception) { null } ?: return null
        val out = ArrayList<ServerBackup>()
        for (i in 0 until rows.length()) {
            val o = rows.optJSONObject(i) ?: continue
            val id = o.optString("id")
            val mode = o.optString("mode")
            if (id.isEmpty() || (mode != "backup" && mode != "mirror")) continue
            val last = o.opt("lastRun") as? Number
            out.add(ServerBackup(id, mode == "mirror", last?.toLong()?.takeIf { it > 0 }, o.optBoolean("problem"), o.optBoolean("running"), (o.opt("files") as? Number)?.toLong()?.takeIf { it >= 0 }))
        }
        return out
    }

    /** The backups now; null when the server cannot say (an older server has no such route, or it failed). */
    fun fetch(client: PeerHttp): List<ServerBackup>? =
        client.request("GET", "/api/v1/me/backups", timeoutMs = 15_000L).use { r ->
            if (r.code != 200) return null
            parse(r.body?.string() ?: return null)
        }
}
