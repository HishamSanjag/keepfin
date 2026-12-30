package app.keepfin.ui.theme

import android.app.UiModeManager
import android.content.Context
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.keepfin.core.theme.Corners
import app.keepfin.core.theme.Density
import app.keepfin.core.theme.Mode
import app.keepfin.core.theme.ThemePrefs
import app.keepfin.core.theme.Themes

/*
 * The whole look comes from the shared core's theme package (ThemePrefs, Themes): twelve sets of neutrals, the accents,
 * corners, density and typeface. ThemeColors.kt maps the tokens to Material 3 and the product roles.
 */

val LocalStudioColors = staticCompositionLocalOf { keepfinColors(Themes.resolve(null, dark = true), null).second }

/** The person's saved look, for the few places that depend on more than colours. */
val LocalThemePrefs = staticCompositionLocalOf { ThemePrefs() }

/** True when the user disabled animations (Developer options or accessibility "Remove animations"). */
val LocalReducedMotion = staticCompositionLocalOf { false }

object Studio {
    val colors: StudioColors @Composable get() = LocalStudioColors.current
    val reducedMotion: Boolean @Composable get() = LocalReducedMotion.current
    val density: Density @Composable get() = LocalThemePrefs.current.density
    /** Whether pages and the player take colour from the artwork. */
    val artworkColour: Boolean @Composable get() = LocalThemePrefs.current.artwork
    val media: MediaColors get() = MediaColors
}

/** A row's vertical padding (on each side) at the chosen density. */
@Composable
fun rowPadding(standard: Dp): Dp = (standard + rowChange() / 2).coerceAtLeast(2.dp)

/** A row's smallest height at the chosen density, never under the 48dp touch target. */
@Composable
fun rowHeight(standard: Dp): Dp = (standard + rowChange()).coerceAtLeast(48.dp)

@Composable
private fun rowChange(): Dp = when (Studio.density) {
    Density.Compact -> (-4).dp
    Density.Standard -> 0.dp
    Density.Roomy -> 6.dp
}

private fun shapes(corners: Corners): Shapes {
    val panel = RoundedCornerShape(corners.panel.dp)
    return Shapes(
        extraSmall = RoundedCornerShape((corners.control / 2).dp),
        small = RoundedCornerShape(corners.control.dp),
        medium = RoundedCornerShape(corners.card.dp),
        large = panel,
        extraLarge = panel,
    )
}

/** Tabular figures keep sizes, speeds and ETAs from jittering while they change. */
fun TextStyle.tabular(): TextStyle = copy(fontFeatureSettings = "tnum")

enum class ThemeMode(val core: Mode) {
    SYSTEM(Mode.System), LIGHT(Mode.Light), DARK(Mode.Dark);

    val wire: String get() = core.wire
    val label: String get() = core.label

    companion object { fun of(value: String?) = entries.firstOrNull { it.wire == value } ?: SYSTEM }
}

/** Whether the phone has its own accent colour to offer (Android 12 and later). */
fun supportsDynamicColor() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

/** The accent to ask the core for: the phone's own colour as `#rrggbb` when "system" was chosen. */
internal fun accentFor(context: Context, accent: String, dark: Boolean): String = when {
    accent != ThemePrefs.SYSTEM_ACCENT -> accent
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S -> ""
    else -> (if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)).primary.rgb().hex
}

private fun systemAsksForContrast(context: Context): Boolean =
    Build.VERSION.SDK_INT >= 34 && runCatching { context.getSystemService(UiModeManager::class.java).contrast >= 0.5f }.getOrDefault(false)

@Composable
fun KeepfinTheme(prefs: ThemePrefs = ThemePrefs(), content: @Composable () -> Unit) {
    val context = LocalContext.current
    val systemDark = isSystemInDarkTheme()
    val moreContrast = remember(context) { systemAsksForContrast(context) }
    val preset = prefs.preset(systemDark, moreContrast)
    val accent = remember(context, prefs.accent, preset) { accentFor(context, prefs.accent, preset.dark) }
    val (scheme, studio) = remember(preset, accent) { keepfinColors(preset, accent) }
    val typography = remember(prefs.typeface) { studioTypography(prefs.typeface) }
    val shapes = remember(prefs.corners) { shapes(prefs.corners) }
    val reduced = remember(context) {
        try { Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
        catch (_: Exception) { false }
    }
    CompositionLocalProvider(LocalStudioColors provides studio, LocalReducedMotion provides reduced, LocalThemePrefs provides prefs) {
        MaterialTheme(colorScheme = scheme, typography = typography, shapes = shapes, content = content)
    }
}

/** The default look in one lightness, for tests and screens without saved choices. */
@Composable
fun KeepfinTheme(mode: ThemeMode, content: @Composable () -> Unit) = KeepfinTheme(ThemePrefs(mode = mode.core), content)
