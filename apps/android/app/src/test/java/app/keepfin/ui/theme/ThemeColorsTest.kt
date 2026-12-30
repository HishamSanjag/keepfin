package app.keepfin.ui.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import app.keepfin.core.theme.Mode
import app.keepfin.core.theme.ThemePrefs
import app.keepfin.core.theme.Themes
import app.keepfin.core.theme.contrast
import app.keepfin.ui.lookFromOldSettings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeColorsTest {
    @Test fun oldSettingsBecomeTheNewLook() {
        assertEquals(ThemePrefs(), lookFromOldSettings(null, dynamicColor = false, pureBlack = false))
        assertEquals(Mode.Light, lookFromOldSettings("light", dynamicColor = false, pureBlack = false).mode)
        val both = lookFromOldSettings("dark", dynamicColor = true, pureBlack = true)
        assertEquals(Mode.Dark, both.mode)
        assertEquals(ThemePrefs.SYSTEM_ACCENT, both.accent)
        assertEquals("onyx", both.dark)
        // what is saved reads back as it was
        assertEquals(both, ThemePrefs.read(ThemePrefs.write(both)))
    }

    private fun pairs(s: ColorScheme, c: StudioColors): List<Triple<String, Color, Color>> = listOf(
        Triple("primary", s.onPrimary, s.primary), Triple("primaryContainer", s.onPrimaryContainer, s.primaryContainer),
        Triple("secondary", s.onSecondary, s.secondary), Triple("secondaryContainer", s.onSecondaryContainer, s.secondaryContainer),
        Triple("tertiary", s.onTertiary, s.tertiary), Triple("tertiaryContainer", s.onTertiaryContainer, s.tertiaryContainer),
        Triple("background", s.onBackground, s.background), Triple("surface", s.onSurface, s.surface),
        Triple("surfaceVariant", s.onSurfaceVariant, s.surfaceVariant),
        Triple("lowest", s.onSurface, s.surfaceContainerLowest), Triple("low", s.onSurfaceVariant, s.surfaceContainerLow),
        Triple("container", s.onSurfaceVariant, s.surfaceContainer), Triple("high", s.onSurfaceVariant, s.surfaceContainerHigh),
        Triple("highest", s.onSurface, s.surfaceContainerHighest),
        Triple("error", s.onError, s.error), Triple("errorContainer", s.onErrorContainer, s.errorContainer),
        Triple("inverse", s.inverseOnSurface, s.inverseSurface), Triple("inversePrimary", s.inversePrimary, s.inverseSurface),
        Triple("action", c.onAction, c.action), Triple("accentText", c.accentText, s.background), Triple("accentText on raised", c.accentText, c.raised),
    )

    @Test fun everyThemeAndAccentKeepsItsPairsReadable() {
        val accents = listOf("") + Themes.accents.map { it.id } + listOf("#ff00ff", "#ffff00", "#000000", "#ffffff")
        val failed = mutableListOf<String>()
        for (preset in Themes.presets + Themes.presets.map { it.stronger }) for (accent in accents) {
            val (scheme, studio) = keepfinColors(preset, accent)
            for ((name, on, ground) in pairs(scheme, studio)) {
                val ratio = contrast(on.rgb(), ground.rgb())
                if (ratio < 4.5) failed += "${preset.id} '$accent' $name ${"%.2f".format(ratio)}"
            }
        }
        assertTrue(failed.joinToString("\n"), failed.isEmpty())
    }

    @Test fun aPhoneSetToMoreContrastStillShowsTheChosenThemeAndAccent() {
        fun shown(look: ThemePrefs) = keepfinColors(look.preset(systemDark = false, moreContrast = true), look.accent).first
        val pine = shown(ThemePrefs(Mode.Dark, dark = "pine"))
        val dusk = shown(ThemePrefs(Mode.Dark, dark = "dusk"))
        assertTrue(pine.background != dusk.background && pine.primary != dusk.primary)
        assertTrue(shown(ThemePrefs(Mode.Dark, dark = "pine", accent = "rose")).primary != pine.primary)
    }

    @Test fun onyxLiesOnTrueBlack() {
        assertEquals(Color.Black, keepfinColors(Themes.preset("onyx")!!, null).first.background)
    }
}
