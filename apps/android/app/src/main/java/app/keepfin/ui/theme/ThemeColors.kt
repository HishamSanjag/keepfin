package app.keepfin.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import app.keepfin.core.theme.Preset
import app.keepfin.core.theme.Rgb
import app.keepfin.core.theme.Themes
import app.keepfin.core.theme.contrast
import app.keepfin.core.theme.mix

/** Product roles Material does not name. */
@Immutable
data class StudioColors(
    val action: Color,
    val onAction: Color,
    /** Accent readable as text or a thin icon on every ground. */
    val accentText: Color,
    /** A card that stands above the canvas. */
    val raised: Color,
    val floor: Color,
    val rail: Color,
    val line: Color,
    val lineStrong: Color,
    val text3: Color,
    val selected: Color,
    val success: Color,
    val warning: Color,
    val dark: Boolean,
    val preset: Preset,
) {
    val separator: Color get() = line

    /** The colour the top of a page takes from its artwork, always readable. */
    fun wash(artwork: Color): Color = Themes.wash(preset, artwork.rgb()).color()
}

/** Colours of things drawn on top of a picture: light on dark in every theme. */
object MediaColors {
    val text = Color(0xFFFFFFFF)
    val text2 = Color(0xFFC9CFDB)
    val shade = Color(0xFF000000)
    /** Dark ink on a white control over a picture. */
    val ink = Color(0xFF111318)
    val panel = Color(0xFF101218)
    val line = Color(0x80FFFFFF)
    val hover = Color(0x24FFFFFF)
    val track = Color(0x80000000)
    val link = Color(0xFFA7C3FF)
    val danger = Color(0xFFFF9E9A)
    val live = Color(0xFFD93025)
    val loop = Color(0xFFFFB300)
    val warm = Color(0xFFFFD6AA)
}

internal fun Rgb.color(): Color = Color(r, g, b)

internal fun Color.rgb(): Rgb = toArgb().let { Rgb((it shr 16) and 255, (it shr 8) and 255, it and 255) }

/** The core's tokens as the Material scheme and the product roles of the phone. */
internal fun keepfinColors(preset: Preset, accent: String?): Pair<ColorScheme, StudioColors> {
    val tokens = Themes.tokens(preset, accent)
    fun rgb(name: String) = Rgb.of(tokens.getValue(name))!!
    fun c(name: String) = rgb(name).color()
    val dark = preset.dark
    val white = Rgb(255, 255, 255)
    // Onyx is the choice for OLED screens: the app lies on true black
    val canvas = if (preset.id == "onyx") rgb("floor") else rgb("canvas")
    val surface = rgb("surface")
    val raised = rgb("raised")
    val text = rgb("text")
    fun tint(name: String, share: Double) = mix(surface, rgb(name), share).color()
    // the other lightness's accent reads on the inverse surface; the canvas does when it cannot
    val other = Rgb.of(Themes.tokens(Themes.resolve(null, !dark), accent).getValue("accent-text"))!!
    val inversePrimary = if (contrast(other, text) >= 4.5) other.color() else canvas.color()
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = c("accent"), onPrimary = c("on-accent"), primaryContainer = c("selected"), onPrimaryContainer = text.color(),
        inversePrimary = inversePrimary,
        secondary = c("text-2"), onSecondary = canvas.color(), secondaryContainer = raised.color(), onSecondaryContainer = text.color(),
        tertiary = c("success"), onTertiary = canvas.color(), tertiaryContainer = tint("success", 0.14), onTertiaryContainer = text.color(),
        background = canvas.color(), onBackground = text.color(), surface = canvas.color(), onSurface = text.color(),
        surfaceVariant = raised.color(), onSurfaceVariant = c("text-2"), surfaceTint = c("accent"),
        surfaceBright = if (dark) c("line") else surface.color(), surfaceDim = c("floor"),
        surfaceContainerLowest = if (dark) c("floor") else surface.color(),
        surfaceContainerLow = c("surface-2"), surfaceContainer = surface.color(), surfaceContainerHigh = raised.color(),
        surfaceContainerHighest = mix(raised, rgb("line"), 0.5).color(),
        inverseSurface = text.color(), inverseOnSurface = canvas.color(),
        outline = c("field-border"), outlineVariant = c("line"),
        error = c("danger"), onError = if (dark) canvas.color() else white.color(),
        errorContainer = tint("danger", 0.14), onErrorContainer = text.color(),
        scrim = MediaColors.shade,
    )
    val studio = StudioColors(
        action = c("accent"), onAction = c("on-accent"), accentText = c("accent-text"), raised = c("overlay"), floor = c("floor"),
        rail = c("rail"), line = c("line"), lineStrong = c("line-strong"), text3 = c("text-3"), selected = c("selected"),
        success = c("success"), warning = c("warning"), dark = dark, preset = preset,
    )
    return scheme to studio
}
