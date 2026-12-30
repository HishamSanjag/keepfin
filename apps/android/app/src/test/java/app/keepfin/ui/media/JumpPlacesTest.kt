package app.keepfin.ui.media

import app.keepfin.core.layout.SortKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

class JumpPlacesTest {
    private val utc = TimeZone.getTimeZone("UTC")
    private fun day(year: Int, month: Int, day: Int = 15) = Calendar.getInstance(utc).apply { clear(); set(year, month, day) }.timeInMillis

    @Test fun lettersIgnoreAccentsAndGatherTheRestUnderHash() {
        assertEquals("E", JumpPlaces.letterOf("éclair"))
        assertEquals("#", JumpPlaces.letterOf("99 red balloons"))
        assertEquals("#", JumpPlaces.letterOf(null))
        val places = JumpPlaces.letters(SortKey.Title, reverse = false)
        assertEquals(27, places.size)
        assertEquals("#", places.first().label)
        assertEquals("#", JumpPlaces.letters(SortKey.Title, reverse = true).last().label)
        // the key of a letter sorts before every title that starts with it
        assertEquals("b", places[2].key!![0])
    }

    @Test fun monthsRunFromTheNewestAndBecomeYearsWhenTooMany() {
        val months = JumpPlaces.months(day(2026, Calendar.MARCH), day(2025, Calendar.NOVEMBER), reverse = false, zone = utc, locale = Locale.US)
        assertEquals(listOf("March 2026", "February 2026", "January 2026", "December 2025", "November 2025"), months.map { it.label })
        assertEquals("2026", months.first().short)
        assertTrue((months.first().key!![0] as Long) > day(2026, Calendar.MARCH, 31))
        val years = JumpPlaces.months(day(2026, Calendar.MARCH), day(2020, Calendar.MAY), reverse = false, zone = utc, locale = Locale.US)
        assertEquals((2026 downTo 2020).map { it.toString() }, years.map { it.label })
        val oldest = JumpPlaces.months(day(2026, Calendar.MARCH), day(2026, Calendar.JANUARY), reverse = true, zone = utc, locale = Locale.US)
        assertEquals("January 2026", oldest.first().label)
    }

    @Test fun aListInMemoryGetsOnePlacePerLetterAndMonth() {
        assertEquals(listOf("A" to 0, "B" to 2), JumpPlaces.byName(listOf("Abba", "air", "Blur")).map { it.label to it.index })
        val months = JumpPlaces.byDate(listOf(day(2026, Calendar.MARCH), day(2026, Calendar.MARCH, 2), day(2026, Calendar.JANUARY)), utc, Locale.US)
        assertEquals(listOf("March 2026" to 0, "January 2026" to 2), months.map { it.label to it.index })
    }
}
