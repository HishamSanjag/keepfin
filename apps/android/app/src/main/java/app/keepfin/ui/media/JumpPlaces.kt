package app.keepfin.ui.media

import app.keepfin.PageKey
import app.keepfin.core.layout.SortKey
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** A place the jump strip can go to: [label] for the bubble, [short] on the strip, and where it is ([index] in a list, [key] in a paged one). */
data class Jump(val label: String, val short: String = label, val index: Int = 0, val key: PageKey? = null)

/** A list shorter than this has no strip. */
const val JUMP_MIN = 60
private const val MOST = 30

object JumpPlaces {
    fun letterOf(text: String?): String {
        val first = app.keepfin.LibraryViewsKeys.fold(text).firstOrNull()?.uppercaseChar() ?: return "#"
        return if (first.isLetter()) first.toString() else "#"
    }

    private const val LAST = "￿"

    /** `#` and A to Z for a paged list sorted by name; turned around when the list is. */
    fun letters(sort: SortKey, reverse: Boolean): List<Jump> {
        val letters = listOf("#") + ('A'..'Z').map { it.toString() }
        val places = letters.map { letter ->
            val at = if (letter == "#") "" else letter.lowercase(Locale.ROOT)
            // turned around, a letter starts at its last word
            val word = if (!reverse) at else (if (letter == "#") "`" else at) + LAST
            Jump(letter, key = nameKey(sort, word, reverse))
        }
        return if (reverse) places.asReversed() else places
    }

    private fun nameKey(sort: SortKey, word: String, reverse: Boolean): PageKey {
        val text = if (reverse) LAST else ""
        val number = if (reverse) Long.MAX_VALUE else 0L
        return if (sort == SortKey.Title) listOf(word, text) else listOf(word, text, number, number, text, text)
    }

    private fun month(time: Long, zone: TimeZone) = Calendar.getInstance(zone).apply { timeInMillis = time }
    private fun name(c: Calendar, style: Int, locale: Locale) = c.getDisplayName(Calendar.MONTH, style, locale).orEmpty()

    /** "March 2026", the heading of a month and the bubble of the strip. */
    fun monthTitle(time: Long, zone: TimeZone = TimeZone.getDefault(), locale: Locale = Locale.getDefault()): String =
        month(time, zone).let { "${name(it, Calendar.LONG, locale)} ${it.get(Calendar.YEAR)}" }

    fun monthKey(time: Long, zone: TimeZone = TimeZone.getDefault()): Int = month(time, zone).let { it.get(Calendar.YEAR) * 12 + it.get(Calendar.MONTH) }

    /**
     * The months from the newest to the oldest item of a list by date, as years once there are too many for the strip.
     * [reverse]: the list shows the oldest first.
     */
    fun months(newest: Long, oldest: Long, reverse: Boolean, zone: TimeZone = TimeZone.getDefault(), locale: Locale = Locale.getDefault()): List<Jump> {
        val from = monthKey(oldest, zone)
        val to = monthKey(newest, zone)
        if (newest < oldest || to - from < 0) return emptyList()
        val years = to - from + 1 > 24
        val keys = if (years) (to / 12 downTo from / 12).map { it * 12 + 11 } else (to downTo from).toList()
        val jumps = keys.mapIndexed { i, k ->
            val start = Calendar.getInstance(zone).apply { clear(); set(k / 12, k % 12, 1) }
            val end = Calendar.getInstance(zone).apply { clear(); set(k / 12, k % 12, 1); add(Calendar.MONTH, 1) }
            val year = (k / 12).toString()
            val label = if (years) year else "${name(start, Calendar.LONG, locale)} $year"
            val short = when {
                years || i == 0 || k % 12 == 0 -> year
                else -> name(start, Calendar.SHORT, locale)
            }
            // oldest first: a year starts in its January
            val first = if (years) Calendar.getInstance(zone).apply { clear(); set(k / 12, 0, 1) } else start
            Jump(label, short, key = if (reverse) listOf(first.timeInMillis, "") else listOf(end.timeInMillis - 1, LAST))
        }
        val thinned = thin(jumps)
        return if (reverse) thinned.asReversed() else thinned
    }

    /** The first place of each letter of a list that is all here, in its own order. */
    fun byName(names: List<String?>): List<Jump> {
        val places = ArrayList<Jump>()
        names.forEachIndexed { i, n -> letterOf(n).let { letter -> if (places.lastOrNull()?.label != letter) places += Jump(letter, index = i) } }
        return thin(places)
    }

    /** The first place of each month of a list that is all here. */
    fun byDate(times: List<Long>, zone: TimeZone = TimeZone.getDefault(), locale: Locale = Locale.getDefault()): List<Jump> {
        val places = ArrayList<Pair<Int, Jump>>()
        times.forEachIndexed { i, t ->
            val key = monthKey(t, zone)
            if (places.lastOrNull()?.first != key) {
                val c = month(t, zone)
                val short = if (places.isEmpty() || c.get(Calendar.MONTH) == 0) c.get(Calendar.YEAR).toString() else name(c, Calendar.SHORT, locale)
                places += key to Jump(monthTitle(t, zone, locale), short, index = i)
            }
        }
        return thin(places.map { it.second })
    }

    private fun thin(jumps: List<Jump>): List<Jump> =
        if (jumps.size <= MOST) jumps else jumps.filterIndexed { i, _ -> i % ((jumps.size + MOST - 1) / MOST) == 0 }
}
