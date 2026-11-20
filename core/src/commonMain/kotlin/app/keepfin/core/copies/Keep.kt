package app.keepfin.core.copies

// The two tiers of what a device keeps (dev-docs/plans/SERVER-MODE-SPEC.md section 4, option C). ALWAYS is what the person chose;
// AUTOMATIC is what the device keeps on its own up to a cap. Pure and portable: [desiredSetFrom] and the Windows SQL reader both
// call [autoPicks], so the rule is decided once.

private const val DAY_MS = 86_400_000L

/** An item the automatic tier may keep: [bytes] is its head revision plus its companions. */
data class KeepCandidate(val itemId: String, val bytes: Long, val favourite: Boolean, val lastPlayedAtMs: Long?)

/**
 * The items the automatic tier keeps, in the order they were chosen. Candidates are, in this order: items downloaded from this
 * device ([downloadedHere]), favourites, items played within `sinceDays` of [nowMs]; inside each group the most recently played
 * first, then by id. An item is added while the running total stays within `capBytes` (one that does not fit is skipped, a
 * smaller later one may still fit). Items in [alwaysIds] are never picked and never counted.
 */
fun autoPicks(candidates: List<KeepCandidate>, alwaysIds: Set<String>, downloadedHere: Set<String>, auto: AutoKeep, nowMs: Long): List<String> {
    if (auto.capBytes <= 0) return emptyList()
    val since = nowMs - auto.sinceDays.toLong() * DAY_MS
    val ranked = ArrayList<Pair<Int, KeepCandidate>>()
    for (c in candidates) {
        if (c.itemId in alwaysIds) continue
        val group = when {
            c.itemId in downloadedHere -> 0
            c.favourite -> 1
            (c.lastPlayedAtMs ?: Long.MIN_VALUE) >= since && c.lastPlayedAtMs != null -> 2
            else -> continue
        }
        ranked.add(group to c)
    }
    ranked.sortWith(
        compareBy<Pair<Int, KeepCandidate>> { it.first }
            .thenByDescending { it.second.lastPlayedAtMs ?: 0L }
            .thenBy { it.second.itemId },
    )
    val picked = ArrayList<String>()
    val seen = HashSet<String>()
    var total = 0L
    for ((_, c) in ranked) {
        if (!seen.add(c.itemId)) continue
        if (total + c.bytes > auto.capBytes) continue
        total += c.bytes
        picked.add(c.itemId)
    }
    return picked
}

/** One file this device holds: [contentId] is what the server confirms; [lastPlayedAtMs] orders the eviction. */
data class KeptFile(val path: String, val itemId: String, val contentId: String, val bytes: Long, val tier: Tier, val lastPlayedAtMs: Long?)

/**
 * The automatic files to remove so the automatic ones fit in [capBytes], least recently played first (then by path). Never an
 * [Tier.Always] file, and never one whose content the server has not confirmed ([confirmedContentIds]): a file only this device
 * holds stays, even if the device stays over the cap.
 */
fun evictionOrder(files: List<KeptFile>, capBytes: Long, confirmedContentIds: Set<String>): List<KeptFile> {
    val auto = files.filter { it.tier == Tier.Auto }
    var total = auto.sumOf { it.bytes }
    if (total <= capBytes) return emptyList()
    val removable = auto.filter { it.contentId in confirmedContentIds }
        .sortedWith(compareBy<KeptFile> { it.lastPlayedAtMs ?: 0L }.thenBy { it.path })
    val out = ArrayList<KeptFile>()
    for (f in removable) {
        if (total <= capBytes) break
        out.add(f)
        total -= f.bytes
    }
    return out
}
