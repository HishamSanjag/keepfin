package app.keepfin.core.theme

import app.keepfin.core.json.JsonBool
import app.keepfin.core.json.JsonObject
import app.keepfin.core.json.JsonString
import app.keepfin.core.json.JsonValue
import app.keepfin.core.json.jsonQuote
import app.keepfin.core.json.parseJson

// What a person chose about how the app looks, apart from what is on the pages. Both apps store and read the same text.

enum class Mode(val wire: String, val label: String) {
    System("system", "System"), Light("light", "Light"), Dark("dark", "Dark");

    companion object {
        fun of(wire: String?): Mode? = entries.firstOrNull { it.wire == wire }
    }
}

/** How round things are: [control] for buttons and fields, [card] for covers and cards, [panel] for the big surfaces and windows. */
enum class Corners(val wire: String, val label: String, val control: Int, val card: Int, val panel: Int) {
    Sharp("sharp", "Sharp", 3, 3, 4), Standard("standard", "Standard", 8, 10, 12), Round("round", "Round", 16, 16, 20);

    companion object {
        fun of(wire: String?): Corners = entries.firstOrNull { it.wire == wire } ?: Standard
    }
}

/** How close together rows and controls sit. It never changes the size of the words, and on a phone every target stays 48 dp. */
enum class Density(val wire: String, val label: String, val row: Int, val control: Int, val gap: Int) {
    Compact("compact", "Compact", 40, 28, 10), Standard("standard", "Standard", 44, 32, 14), Roomy("roomy", "Roomy", 52, 36, 18);

    companion object {
        fun of(wire: String?): Density = entries.firstOrNull { it.wire == wire } ?: Standard
    }
}

enum class Typeface(val wire: String, val label: String) {
    Keepfin("keepfin", "Keepfin"), System("system", "This device’s own");

    companion object {
        fun of(wire: String?): Typeface = entries.firstOrNull { it.wire == wire } ?: Keepfin
    }
}

data class ThemePrefs(
    val mode: Mode = Mode.System,
    /** The set for dark and the set for light; the mode says which one shows. */
    val dark: String = Themes.DEFAULT_DARK,
    val light: String = Themes.DEFAULT_LIGHT,
    /** Empty for the set's own accent, a ready-made accent's id, `system`, or `#rrggbb`. */
    val accent: String = "",
    val contrast: Boolean = false,
    val corners: Corners = Corners.Standard,
    val density: Density = Density.Standard,
    val typeface: Typeface = Typeface.Keepfin,
    /** The top of a page takes the colour of its artwork. */
    val artwork: Boolean = true,
) {
    /** What shows now. [moreContrast]: the system asks for it. */
    fun preset(systemDark: Boolean, moreContrast: Boolean = false): Preset {
        val isDark = when (mode) {
            Mode.System -> systemDark
            Mode.Light -> false
            Mode.Dark -> true
        }
        return Themes.resolve(if (isDark) dark else light, isDark, contrast || moreContrast)
    }

    companion object {
        const val SYSTEM_ACCENT = "system"

        private fun JsonValue?.field(name: String) = (this as? JsonObject)?.members?.get(name)
        private fun JsonValue?.str() = (this as? JsonString)?.value
        private fun JsonValue?.on() = (this as? JsonBool)?.value

        /** Saved text made whole; anything unknown falls back to its default. */
        fun read(text: String?): ThemePrefs {
            val v = if (text.isNullOrBlank()) null else runCatching { parseJson(text) }.getOrNull()
            val accent = v.field("accent").str().orEmpty()
            return ThemePrefs(
                mode = Mode.of(v.field("mode").str()) ?: Mode.System,
                dark = Themes.resolve(v.field("dark").str(), dark = true).id,
                light = Themes.resolve(v.field("light").str(), dark = false).id,
                accent = accent.takeIf { it == SYSTEM_ACCENT || Themes.accents.any { a -> a.id == it } || Rgb.of(it) != null } ?: "",
                contrast = v.field("contrast").on() ?: false,
                corners = Corners.of(v.field("corners").str()),
                density = Density.of(v.field("density").str()),
                typeface = Typeface.of(v.field("typeface").str()),
                artwork = v.field("artwork").on() ?: true,
            )
        }

        fun write(p: ThemePrefs): String =
            "{\"mode\":${jsonQuote(p.mode.wire)},\"dark\":${jsonQuote(p.dark)},\"light\":${jsonQuote(p.light)},\"accent\":${jsonQuote(p.accent)},\"contrast\":${p.contrast}," +
                "\"corners\":${jsonQuote(p.corners.wire)},\"density\":${jsonQuote(p.density.wire)},\"typeface\":${jsonQuote(p.typeface.wire)},\"artwork\":${p.artwork}}"
    }
}
