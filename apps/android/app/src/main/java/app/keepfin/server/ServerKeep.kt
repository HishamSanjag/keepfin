package app.keepfin.server

import app.keepfin.core.copies.AutoKeep
import app.keepfin.core.copies.Holds
import app.keepfin.folder.writeLocalAtomic
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

// What this phone keeps of the server's media files (dev-docs/plans/SERVER-MODE.md section 5, option C): "Always on this phone" for chosen
// items, spaces and playlists, plus an automatic tier up to a size. The rules of which items and in which order are the core's
// (Holds, autoPicks, evictionOrder); this file only holds the person's choices.

private const val GB = 1024L * 1024 * 1024

/** The person's keep choices. [autoCapBytes] null means the default for this phone ([defaultAutoCap]); 0 turns the automatic tier off. */
data class KeepRules(
    val items: Set<String> = emptySet(),
    val spaces: Set<String> = emptySet(),
    val playlists: Set<String> = emptySet(),
    /** Keep every file (what a PC does by default). */
    val everything: Boolean = false,
    val autoCapBytes: Long? = null,
    /** An item played within this many days qualifies for the automatic tier. */
    val autoDays: Int = 30,
) {
    /** The core's holds for these rules on a phone with [freeBytes] free. */
    fun holds(freeBytes: Long?): Holds {
        val cap = autoCapBytes ?: defaultAutoCap(freeBytes)
        return Holds(all = everything, spaces = spaces, playlists = playlists, items = items, favourites = false, auto = if (cap > 0) AutoKeep(cap, autoDays) else null)
    }

    fun json(): JSONObject = JSONObject().put("v", 1).put("items", JSONArray(items.sorted())).put("spaces", JSONArray(spaces.sorted())).put("playlists", JSONArray(playlists.sorted()))
        .put("everything", everything).put("autoDays", autoDays).apply { autoCapBytes?.let { put("autoCapBytes", it) } }

    companion object {
        fun of(o: JSONObject): KeepRules {
            fun set(name: String) = o.optJSONArray(name)?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet()
            return KeepRules(set("items"), set("spaces"), set("playlists"), o.optBoolean("everything"), if (o.has("autoCapBytes")) o.optLong("autoCapBytes").coerceAtLeast(0) else null, o.optInt("autoDays", 30).coerceAtLeast(0))
        }
    }
}

/** The phone's automatic size: 20 GB, or a quarter of the free space when that is less (unknown free space: 20 GB). */
fun defaultAutoCap(freeBytes: Long?): Long = if (freeBytes == null) 20 * GB else minOf(20 * GB, freeBytes / 4)

internal class KeepStore(private val file: File) {
    @Volatile private var cached: KeepRules? = null

    fun get(): KeepRules = cached ?: (try { KeepRules.of(JSONObject(file.readText(Charsets.UTF_8))) } catch (e: Exception) { KeepRules() }).also { cached = it }

    fun set(rules: KeepRules) {
        file.parentFile?.mkdirs()
        writeLocalAtomic(file, rules.json().toString(2).toByteArray(Charsets.UTF_8))
        cached = rules
    }
}
