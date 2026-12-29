package app.keepfin.server

import app.keepfin.core.copies.AutoKeep
import app.keepfin.core.copies.Holds
import app.keepfin.folder.sql.KeepContext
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

/**
 * What this phone let go or asked for one item at a time (plan FILES-AND-PLACES R3): [released] items were removed from this phone by the
 * person or by the automatic tier, so no rule brings them back until they are kept or got again; [once] items are wanted for the files
 * step even when no rule keeps them ("Get it on this phone"), and stay through automatic making room until removed. Held in a small file;
 * with no file it only lives in memory (tests).
 */
internal class HeldChoices(private val file: File? = null) {
    private var released: Set<String>? = null
    private var once: Set<String>? = null
    private var got: Set<String> = emptySet()
    private var holding: Set<String> = emptySet() // not saved: it only has to outlast the pause that follows

    @Synchronized private fun load() {
        if (released != null) return
        val o = try { JSONObject(file!!.readText(Charsets.UTF_8)) } catch (e: Exception) { JSONObject() }
        fun set(name: String) = o.optJSONArray(name)?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() } ?: emptySet()
        released = set("released")
        once = set("once")
        got = set("got")
    }

    @Synchronized private fun save() {
        val f = file ?: return
        f.parentFile?.mkdirs()
        writeLocalAtomic(f, JSONObject().put("v", 1).put("released", JSONArray(released!!.sorted())).put("once", JSONArray(once!!.sorted())).put("got", JSONArray(got.sorted())).toString().toByteArray(Charsets.UTF_8))
    }

    @Synchronized fun released(): Set<String> { load(); return released!! }
    @Synchronized fun once(): Set<String> { load(); return once!! }

    /** The file left this phone and no rule may bring it back. */
    @Synchronized fun release(ids: Collection<String>) { load(); released = released!! + ids; once = once!! - ids.toSet(); got = got - ids.toSet(); holding = holding - ids.toSet(); save() }

    /** The person wants it here again: kept, or got once. */
    @Synchronized fun want(ids: Collection<String>, once: Boolean) {
        load()
        released = released!! - ids.toSet()
        if (once) this.once = this.once!! + ids
        save()
    }

    /** What automatic making room never takes. */
    @Synchronized fun kept(): Set<String> { load(); return got + holding }

    /** "Get it on this phone". */
    @Synchronized fun got(ids: Collection<String>) { load(); got = got + ids; want(ids, once = true) }

    /** Items "Get them, then pause" is fetching. */
    @Synchronized fun hold(ids: Collection<String>) { holding = holding + ids }
    @Synchronized fun unhold() { holding = emptySet() }

    /** The files step brought it: it is a normal file again. */
    @Synchronized fun arrived(ids: Collection<String>) { load(); if (ids.any { it in once!! }) { once = once!! - ids.toSet(); save() } }

    /** A new library: nothing is remembered. */
    @Synchronized fun clear() { released = emptySet(); once = emptySet(); got = emptySet(); holding = emptySet(); file?.delete() }
}

/** Keeping an item, a space or a playlist brings back what was let go of exactly the items that rule covers, and nothing else (plan FILES-AND-PLACES R3). */
internal fun clearLetGoFor(old: KeepRules, new: KeepRules, port: ServerFilesPort?, choices: HeldChoices, nowMs: Long) {
    val items = new.items - old.items
    val spaces = new.spaces - old.spaces
    val playlists = new.playlists - old.playlists
    val covered = HashSet<String>(items)
    if (port != null && (spaces.isNotEmpty() || playlists.isNotEmpty())) {
        port.desired(Holds(all = false, spaces = spaces, playlists = playlists, items = emptySet(), favourites = false, auto = null), KeepContext(nowMs = nowMs, anyPlacement = true)).mapTo(covered) { it.itemId }
    }
    if (covered.isNotEmpty()) choices.want(covered, once = false)
}
