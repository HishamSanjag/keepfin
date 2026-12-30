@file:OptIn(ExperimentalJsExport::class)

package app.keepfin.core.theme

import app.keepfin.core.json.jsonQuote

// The JavaScript surface of the themes (see packages/shared/core/theme.ts).

private fun Map<String, String>.json() = entries.joinToString(",", "{", "}") { "${jsonQuote(it.key)}:${jsonQuote(it.value)}" }

/** [{id, name, dark, tokens}] of every set a person can choose. */
@JsExport
fun themePresetsJson(): String = Themes.presets.joinToString(",", "[", "]") {
    "{\"id\":${jsonQuote(it.id)},\"name\":${jsonQuote(it.name)},\"dark\":${it.dark},\"tokens\":${Themes.tokens(it).json()}}"
}

/** [{id, name, color}]: the ready-made accents, each as it looks on the set [presetId]. */
@JsExport
fun themeAccentsJson(presetId: String): String {
    val preset = Themes.preset(presetId) ?: Themes.preset(Themes.DEFAULT_DARK)!!
    return Themes.accents.joinToString(",", "[", "]") { "{\"id\":${jsonQuote(it.id)},\"name\":${jsonQuote(it.name)},\"color\":${jsonQuote(Themes.tokens(preset, it.id).getValue("accent"))}}" }
}

/** What the saved choices show now: {id, dark, tokens}. [systemAccent] is `#rrggbb` or empty. */
@JsExport
fun themeShownJson(prefsJson: String, systemDark: Boolean, moreContrast: Boolean, systemAccent: String): String {
    val prefs = ThemePrefs.read(prefsJson)
    val preset = prefs.preset(systemDark, moreContrast)
    val accent = if (prefs.accent == ThemePrefs.SYSTEM_ACCENT) systemAccent else prefs.accent
    return "{\"id\":${jsonQuote(preset.id)},\"dark\":${preset.dark},\"contrast\":${preset.contrast},\"tokens\":${Themes.tokens(preset, accent).json()}}"
}

@JsExport
fun themePrefsReadJson(savedJson: String): String = ThemePrefs.write(ThemePrefs.read(savedJson))

/** The colour of a page's top for artwork whose main colour is r, g, b on the set [presetId]; `#rrggbb`. */
@JsExport
fun themeWash(presetId: String, r: Int, g: Int, b: Int): String =
    Themes.wash(Themes.preset(presetId) ?: Themes.preset(Themes.DEFAULT_DARK)!!, Rgb(r.coerceIn(0, 255), g.coerceIn(0, 255), b.coerceIn(0, 255))).hex

/** The measures of corners and density: {corners: {id: {label, control, card, panel}}, density: {id: {label, row, control, gap}}}. */
@JsExport
fun themeMeasuresJson(): String =
    "{\"corners\":{" + Corners.entries.joinToString(",") { "${jsonQuote(it.wire)}:{\"label\":${jsonQuote(it.label)},\"control\":${it.control},\"card\":${it.card},\"panel\":${it.panel}}" } +
        "},\"density\":{" + Density.entries.joinToString(",") { "${jsonQuote(it.wire)}:{\"label\":${jsonQuote(it.label)},\"row\":${it.row},\"control\":${it.control},\"gap\":${it.gap}}" } + "}}"
