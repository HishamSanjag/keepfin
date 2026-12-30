package app.keepfin.core.theme

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sqrt
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ThemesTest {
    private fun Map<String, String>.rgb(token: String) = Rgb.of(getValue(token))!!
    private fun atLeast(least: Double, a: Rgb, b: Rgb, what: String) = assertTrue(contrast(a, b) >= least, "$what: ${a.hex} on ${b.hex} is ${contrast(a, b)}")

    private fun check(preset: Preset, accent: String?) {
        val t = Themes.tokens(preset, accent)
        val name = "${preset.id} with ${accent ?: "its own accent"}"
        for (ground in listOf("floor", "canvas", "rail", "surface", "surface-2", "raised", "overlay"))
            for (text in listOf("text", "text-2", "text-3", "accent-text", "success", "warning", "danger")) atLeast(4.5, t.rgb(text), t.rgb(ground), "$name, $text on $ground")
        for (text in listOf("text", "text-2", "text-3")) atLeast(4.5, t.rgb(text), t.rgb("selected"), "$name, $text on a selected row")
        for (ground in listOf("floor", "canvas", "rail", "surface", "raised")) atLeast(3.0, t.rgb("field-border"), t.rgb(ground), "$name, the edge of a field on $ground")
        for (fill in listOf("accent", "accent-hover", "accent-press")) atLeast(4.5, t.rgb("on-accent"), t.rgb(fill), "$name, words on $fill")
        atLeast(3.0, t.rgb("accent"), t.rgb("canvas"), "$name, the accent as a mark")
        atLeast(4.5, t.rgb("on-danger"), t.rgb("danger-solid").let { if (preset.dark) mix(it, Rgb(0, 0, 0), 0.12) else it }, "$name, words on a red button")
    }

    @Test
    fun every_set_is_readable_with_its_own_and_every_ready_accent() {
        for (preset in Themes.presets) {
            check(preset, null)
            for (accent in Themes.accents) check(preset, accent.id)
        }
    }

    @Test
    fun any_colour_a_person_picks_stays_readable() {
        for (preset in Themes.presets)
            for (hue in 0 until 360 step 10)
                for (light in listOf(0.2, 0.6, 0.95)) check(preset, Oklch(light, 0.2, hue.toDouble()).toRgb().hex)
        for (grey in listOf("#000000", "#808080", "#ffffff")) for (preset in Themes.presets) check(preset, grey)
    }

    @Test
    fun a_wash_of_any_artwork_keeps_text_readable() {
        for (preset in Themes.presets)
            for (hue in 0 until 360 step 12)
                for (light in listOf(0.05, 0.5, 0.98)) {
                    val wash = Themes.wash(preset, Oklch(light, 0.25, hue.toDouble()).toRgb())
                    val t = Themes.tokens(preset)
                    for (text in listOf("text", "text-2")) atLeast(4.5, t.rgb(text), wash, "${preset.id}, $text on a wash of hue $hue")
                }
    }

    @Test
    fun the_right_set_is_shown() {
        assertEquals("ink", Themes.resolve(null, dark = true).id)
        assertEquals("porcelain", Themes.resolve("nonsense", dark = false).id)
        assertEquals("dusk", Themes.resolve("dusk", dark = true).id)
        assertEquals("porcelain", Themes.resolve("dusk", dark = false).id)
        // an accent nobody knows leaves the set's own
        assertEquals(Themes.tokens(Themes.preset("ink")!!), Themes.tokens(Themes.preset("ink")!!, "nonsense"))
    }

    /** Android's or Windows' own contrast setting may be on without the person knowing: the theme they pick must still show. */
    @Test
    fun more_contrast_keeps_the_theme_and_the_accent() {
        for (preset in Themes.presets) {
            val stronger = Themes.resolve(preset.id, preset.dark, moreContrast = true)
            assertEquals(preset.id, stronger.id)
            val usual = Themes.tokens(preset, "rose")
            val t = Themes.tokens(stronger, "rose")
            for (same in listOf("canvas", "surface", "raised", "accent")) assertEquals(usual[same], t[same], "${preset.id}, $same")
            for (ground in listOf("floor", "canvas", "rail", "surface", "raised"))
                for (text in listOf("text", "text-2", "text-3", "accent-text")) atLeast(7.0, t.rgb(text), t.rgb(ground), "${preset.id}, $text on $ground")
            for (ground in listOf("canvas", "surface")) atLeast(3.0, t.rgb("line"), t.rgb(ground), "${preset.id}, a line on $ground")
            check(stronger, null)
            for (accent in Themes.accents) check(stronger, accent.id)
        }
    }

    /** Picking a theme has to be seen: 0.02 is the smallest step an eye notices. */
    @Test
    fun every_background_can_be_told_from_the_others() {
        fun far(a: Oklch, b: Oklch): Double {
            val turn = (a.h - b.h) * PI / 180
            return sqrt((a.l - b.l).pow(2) + a.c.pow(2) + b.c.pow(2) - 2 * a.c * b.c * cos(turn))
        }
        for (a in Themes.presets) for (b in Themes.presets) if (a.id < b.id && a.dark == b.dark) {
            val step = far(Oklch.of(a.neutral[0]), Oklch.of(b.neutral[0]))
            assertTrue(step >= 0.035, "${a.id} and ${b.id} are $step apart")
        }
    }

    @Test
    fun colours_round_trip() {
        for (hex in listOf("#000000", "#ffffff", "#6e8ff0", "#e07a2f", "#0b1222")) assertEquals(hex, Oklch.of(Rgb.of(hex)!!).toRgb().hex)
        assertEquals("#aabbcc", Rgb.of("#ABC")!!.hex)
        assertNull(Rgb.of("blue"))
        assertNull(Rgb.of("#12345g"))
    }
}
