package app.keepfin.core.theme

// The themes of both apps: twelve hand-tuned sets of neutrals, each with an accent of its own, and the rule that makes any other
// accent readable on them. A person only ever picks a set and a hue, so no choice can give unreadable text.

/** How light a set is; the accent's lightness follows it. */
enum class Family(val dark: Boolean, internal val fill: Double, internal val ink: Double, internal val washLight: Double, internal val washChroma: Double) {
    Dark(true, 0.67, 0.78, 0.29, 0.07),
    Dim(true, 0.74, 0.83, 0.36, 0.06),
    Black(true, 0.69, 0.79, 0.24, 0.07),
    Light(false, 0.50, 0.48, 0.93, 0.04),
}

/** One set. [contrast]: the stronger version of a set, see [stronger]. [neutrals]: canvas, rail, surface, raised, line, line-strong, field-border, text, text-2, text-3. [accents]: accent, on-accent, accent-text, selected. */
class Preset internal constructor(val id: String, val name: String, val family: Family, neutrals: String, accents: String, val contrast: Boolean = false) {
    internal val neutral = neutrals.split(' ').map { Rgb.of(it)!! }
    internal val accent = accents.split(' ').map { Rgb.of(it)!! }
    val dark: Boolean get() = family.dark

    /** The same set with stronger text and lines, for "More contrast". */
    val stronger: Preset by lazy { if (contrast) this else Themes.strengthen(this) }
}

/** A ready-made accent. */
class Accent internal constructor(val id: String, val name: String, val hue: Double, val chroma: Double = Themes.MAX_CHROMA)

object Themes {
    internal const val MAX_CHROMA = 0.15
    private const val READABLE = 4.5
    private const val READABLE_MORE = 7.0
    const val DEFAULT_DARK = "ink"
    const val DEFAULT_LIGHT = "porcelain"

    val presets: List<Preset> = listOf(
        Preset("ink", "Ink", Family.Dark, "#111318 #14171d #191d25 #1f2430 #2a3040 #363d50 #5c6680 #eef0f5 #a5adbd #8d96a8", "#6f8ff0 #0b1222 #9fb8ff #1c2748"),
        Preset("onyx", "Onyx", Family.Black, "#08090c #08090c #0f1117 #161922 #212530 #2e3442 #5b6377 #e6e8ec #a5abb8 #9298a6", "#7495f8 #0e1321 #9eb8fe #252d43"),
        Preset("slate", "Slate", Family.Dim, "#23272c #1f2228 #2a2f37 #323842 #3e4552 #4b5464 #758196 #eceff3 #b9c1cf #a9b2c1", "#7faafa #0c1421 #aac8ff #384356"),
        Preset("cobalt-night", "Cobalt Night", Family.Dark, "#0b1531 #0e1937 #131f3e #1b2849 #253458 #324269 #5570b3 #ebf0fc #9aacd6 #869bc9", "#6193f1 #0c1421 #91b7fe #20325b"),
        Preset("cream-on-ink", "Cream on Ink", Family.Dark, "#211f19 #25241d #2b2922 #34322b #413e36 #4f4d44 #7e7c73 #f2f0eb #b0ada3 #a09d94", "#eaddbd #191304 #e8ddc4 #38352e"),
        Preset("cinema", "Cinema", Family.Dark, "#220b0e #270f12 #2e1417 #381c1f #45272a #563537 #766b6b #f0f0f1 #b5a9a9 #a49898", "#eb635e #200e0d #ff958e #542425"),
        Preset("dusk", "Dusk", Family.Dark, "#1e122a #22162f #281b36 #312341 #3e2f4e #4c3d5f #7d6a96 #f2eef6 #b3a7c2 #a294b3", "#a87fd5 #17101f #c7a6ed #3b294d"),
        Preset("pine", "Pine", Family.Dark, "#031e14 #062218 #0a281d #123225 #1d3e31 #2b4d3f #507e72 #ebf2f0 #98b4ab #85a39a", "#36ab91 #041813 #77cab4 #103b2e"),
        Preset("ember", "Ember", Family.Dark, "#281503 #2d1905 #331f09 #3e2711 #4b331b #5b4128 #8d6f5c #f3efeb #bba99d #ab9789", "#cd8134 #1d1106 #e7a870 #482c0e"),
        Preset("porcelain", "Porcelain", Family.Light, "#f5f6f8 #eceef2 #ffffff #eef0f4 #e1e4ea #cfd4dd #8a93a6 #151821 #4a5263 #5a6377", "#2855ce #ffffff #2855ce #e4ebfb"),
        Preset("cream", "Cream", Family.Light, "#f5ead4 #f3e7cf #fdfaf3 #f5ecd8 #e6dabf #d6c9ae #898171 #141925 #4b5265 #596176", "#2c57cd #ffffff #2750c7 #e4e6ee"),
        Preset("mist", "Mist", Family.Light, "#dbeef7 #d6ecf5 #f6fbfe #deeff6 #c7dfe9 #b6ced9 #5d869f #061b26 #2f586f #396882", "#006d91 #ffffff #006789 #d8eaf1"),
    )

    val accents: List<Accent> = listOf(
        Accent("cobalt", "Cobalt", 264.0),
        Accent("violet", "Violet", 300.0),
        Accent("rose", "Rose", 355.0),
        Accent("red", "Red", 25.0),
        Accent("orange", "Orange", 55.0),
        Accent("gold", "Gold", 85.0, 0.13),
        Accent("green", "Green", 150.0, 0.14),
        Accent("teal", "Teal", 190.0, 0.11),
    )

    fun preset(id: String?): Preset? = presets.firstOrNull { it.id == id }

    /** What is really shown: a known set of the wanted lightness, in its stronger version when more contrast is asked for. */
    fun resolve(id: String?, dark: Boolean, moreContrast: Boolean = false): Preset {
        val chosen = preset(id)?.takeIf { it.dark == dark } ?: preset(if (dark) DEFAULT_DARK else DEFAULT_LIGHT)!!
        return if (moreContrast) chosen.stronger else chosen
    }

    internal fun strengthen(preset: Preset): Preset {
        val grounds = preset.neutral.take(4)
        fun at(least: Double, color: Rgb) = readable(Oklch.of(color), grounds, least, lighter = preset.dark)
        val (line, lineStrong, fieldEdge) = preset.neutral.subList(4, 7)
        val text = if (preset.dark) Rgb(255, 255, 255) else Rgb(0, 0, 0)
        val neutrals = grounds + listOf(at(3.0, line), at(4.5, lineStrong), at(4.5, fieldEdge), text, at(9.0, preset.neutral[8]), at(READABLE_MORE, preset.neutral[9]))
        return Preset(preset.id, preset.name, preset.family, neutrals.joinToString(" ") { it.hex }, preset.accent.joinToString(" ") { it.hex }, contrast = true)
    }

    /** An accent's hue and strength: a ready-made one by its id, or any `#rrggbb`. Null (the set's own accent) for anything else. */
    private fun accentOf(text: String?): Pair<Double, Double>? {
        accents.firstOrNull { it.id == text }?.let { return it.hue to it.chroma }
        val picked = Oklch.of(Rgb.of(text) ?: return null)
        return picked.h to minOf(picked.c, MAX_CHROMA)
    }

    /** Moves the lightness away from [grounds] until the colour is readable on all of them. */
    private fun readable(start: Oklch, grounds: List<Rgb>, least: Double, lighter: Boolean): Rgb {
        var color = start
        // a colour that is fine already comes back exactly as it was
        repeat(60) {
            val rgb = color.toRgb()
            if (grounds.all { contrast(rgb, it) >= least }) return rgb
            color = color.copy(l = (color.l + if (lighter) 0.01 else -0.01).coerceIn(0.0, 1.0))
        }
        return color.toRgb()
    }

    /** Every colour of the interface, by its token name (the CSS variables of the desktop, the roles of the phone). */
    fun tokens(preset: Preset, accent: String? = null): Map<String, String> {
        val dark = preset.dark
        val (canvas, rail, surface, raised, line) = preset.neutral
        val (lineStrong, fieldEdge, text, text2, text3) = preset.neutral.subList(5, 10)
        val black = Rgb(0, 0, 0)
        // the ground the panels lie on: a step under the canvas
        val floor = if (preset.family == Family.Black) black else if (preset.contrast) rail else if (dark) mix(canvas, black, 0.42) else mix(rail, lineStrong, 0.3)
        val grounds = listOf(canvas, rail, surface, raised, floor)
        val field = readable(Oklch.of(fieldEdge), grounds, 3.0, lighter = dark)
        val least = if (preset.contrast) READABLE_MORE else READABLE
        val picked = accentOf(accent)
        // the quietest text still reads on a selected row
        fun rowOf(share: Double, color: Rgb): Rgb = generateSequence(share) { it - 0.02 }.map { mix(surface, color, it) }.first { row -> contrast(text3, row) >= 4.5 || row == surface }
        val fill: Rgb
        val onFill: Rgb
        val ink: Rgb
        val selected: Rgb
        if (picked == null) {
            fill = preset.accent[0]; onFill = preset.accent[1]; ink = readable(Oklch.of(preset.accent[2]), grounds, least, lighter = dark)
            selected = preset.accent[3].takeIf { contrast(text3, it) >= 4.5 } ?: rowOf(0.16, fill)
        } else {
            val (hue, chroma) = picked
            // the fill is also drawn as a thin mark on the canvas, and carries words of its own
            fill = readable(Oklch(preset.family.fill, chroma, hue), listOf(canvas, surface), 4.5, lighter = dark)
            onFill = if (dark) readable(Oklch(0.19, 0.03, hue), listOf(fill), 4.5, lighter = false) else Rgb(255, 255, 255)
            ink = readable(Oklch(preset.family.ink, chroma, hue), grounds, least, lighter = dark)
            selected = rowOf(if (dark) 0.17 else 0.10, fill)
        }
        val shade = Oklch.of(fill)
        val step = if (dark) 0.045 else -0.045
        val status = if (dark) STATUS_DARK else STATUS_LIGHT
        return buildMap {
            put("floor", floor.hex)
            put("canvas", canvas.hex)
            put("rail", rail.hex)
            put("surface", surface.hex)
            put("surface-2", mix(canvas, surface, 0.5).hex)
            put("raised", raised.hex)
            put("overlay", if (dark) raised.hex else surface.hex)
            put("hover", text.alpha(if (dark) 0.055 else 0.045))
            put("press", text.alpha(if (dark) 0.09 else 0.08))
            put("line", line.hex)
            put("line-strong", lineStrong.hex)
            put("control", mix(field, text3, 0.2).hex)
            put("field-border", field.hex)
            put("text", text.hex)
            put("text-2", text2.hex)
            put("text-3", text3.hex)
            put("accent", fill.hex)
            put("accent-hover", shade.copy(l = shade.l + step).toRgb().hex)
            put("accent-press", shade.copy(l = shade.l - 0.05).toRgb().hex)
            put("on-accent", onFill.hex)
            put("accent-text", ink.hex)
            put("accent-soft", fill.alpha(if (dark) 0.16 else 0.09))
            put("selected", selected.hex)
            put("selected-line", mix(surface, fill, if (dark) 0.42 else 0.36).hex)
            put("focus", ink.hex)
            put("skeleton", raised.hex)
            put("skeleton-hi", (if (dark) line else surface).hex)
            put("thumb-bg", (if (dark) raised else line).hex)
            put("scrim", (if (dark) mix(canvas, black, 0.6) else text).alpha(if (dark) 0.62 else 0.35))
            putAll(status)
        }
    }

    private val STATUS_DARK = mapOf("success" to "#6fd3a6", "warning" to "#f2c063", "danger" to "#ff9e9a", "danger-solid" to "#e5484d", "on-danger" to "#ffffff")
    private val STATUS_LIGHT = mapOf("success" to "#1d6b49", "warning" to "#8a5800", "danger" to "#b3261e", "danger-solid" to "#c4302a", "on-danger" to "#ffffff")

    /**
     * The colour the top of a page takes from its artwork: only the hue is used, at a lightness and strength that keep every text
     * readable whatever the cover looks like. A grey cover gives a neutral wash.
     */
    fun wash(preset: Preset, artwork: Rgb): Rgb {
        val art = Oklch.of(artwork)
        val family = preset.family
        val chroma = minOf(art.c, family.washChroma)
        val light = if (family.dark) family.washLight else maxOf(family.washLight, 0.93)
        val grounds = listOf(preset.neutral[7], preset.neutral[8])
        var color = Oklch(light, chroma, art.h)
        repeat(40) {
            val rgb = color.toRgb()
            if (grounds.all { contrast(it, rgb) >= 4.5 }) return rgb
            color = color.copy(l = (color.l + if (family.dark) -0.01 else 0.01).coerceIn(0.0, 1.0))
        }
        return color.toRgb()
    }
}
