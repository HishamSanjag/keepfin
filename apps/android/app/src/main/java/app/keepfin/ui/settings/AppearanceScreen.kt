package app.keepfin.ui.settings

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.core.theme.Corners
import app.keepfin.core.theme.Density
import app.keepfin.core.theme.Oklch
import app.keepfin.core.theme.Preset
import app.keepfin.core.theme.Rgb
import app.keepfin.core.theme.ThemePrefs
import app.keepfin.core.theme.Themes
import app.keepfin.core.theme.Typeface
import app.keepfin.core.theme.contrast
import app.keepfin.ui.StudioSheet
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.RowSeparator
import app.keepfin.ui.components.SettingsGroup
import app.keepfin.ui.components.SupportingText
import app.keepfin.ui.components.SwitchRow
import app.keepfin.ui.components.settingAnchor
import app.keepfin.ui.theme.Studio
import app.keepfin.ui.theme.ThemeMode
import app.keepfin.ui.theme.accentFor
import app.keepfin.ui.theme.color
import app.keepfin.ui.theme.supportsDynamicColor

/** Settings, Appearance: the look (theme, accent, shape of things), then the player style and the app icon. */
@Composable
internal fun AppearanceGroup(vm: StudioViewModel) {
    val look = vm.prefs.look
    val choose = vm.prefs::chooseLook
    SettingsGroup("", tag = UiTags.setting("appearance")) {
        ThemeChooser(look, choose)
        RowSeparator()
        AccentChooser(look, choose)
        RowSeparator()
        Choice("Corners", Corners.entries, look.corners, { it.label }, { "corners-${it.wire}" }) { choose(look.copy(corners = it)) }
        Choice("Density", Density.entries, look.density, { it.label }, { "density-${it.wire}" }) { choose(look.copy(density = it)) }
        Choice("Typeface", Typeface.entries, look.typeface, { it.label }, { "typeface-${it.wire}" }) { choose(look.copy(typeface = it)) }
        RowSeparator()
        SwitchRow("Colour from artwork", look.artwork, { choose(look.copy(artwork = it)) },
            subtitle = "Pages and the player take a colour from the cover", tag = UiTags.setting("artwork"))
        SwitchRow("More contrast", look.contrast, { choose(look.copy(contrast = it)) },
            subtitle = "Stronger text and outlines", tag = UiTags.setting("contrast"))
        TextButton(onClick = { choose(ThemePrefs()) }, modifier = Modifier.settingAnchor(UiTags.setting("reset-look")).padding(horizontal = 4.dp).heightIn(min = 48.dp).testTag(UiTags.setting("reset-look"))) {
            Text("Reset look")
        }
        RowSeparator()
        PlayerStyleRow(vm)
        RowSeparator()
        AppIconPicker()
        SupportingText("Text size follows your Android font size and display settings.")
    }
}

/** Whether the dark set shows now, for the chosen mode. */
@Composable
private fun shownDark(look: ThemePrefs): Boolean {
    val colors = Studio.colors
    return when (look.mode.wire) {
        ThemeMode.LIGHT.wire -> false
        ThemeMode.DARK.wire -> true
        else -> colors.dark
    }
}

@Composable
private fun ThemeChooser(look: ThemePrefs, choose: (ThemePrefs) -> Unit) {
    val dark = shownDark(look)
    Column(Modifier.settingAnchor(UiTags.setting("theme")).padding(horizontal = 16.dp, vertical = 10.dp)) {
        Text("Theme", style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.size(8.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            ThemeMode.entries.forEachIndexed { index, mode ->
                SegmentedButton(
                    selected = look.mode == mode.core, onClick = { choose(look.copy(mode = mode.core)) },
                    shape = SegmentedButtonDefaults.itemShape(index, ThemeMode.entries.size), modifier = Modifier.testTag(UiTags.setting("theme-${mode.wire}")),
                ) { Text(mode.label) }
            }
        }
        for ((label, isDark) in listOf("Dark" to true, "Light" to false)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 12.dp, bottom = 4.dp).semantics { heading() })
            val presets = remember(isDark) { Themes.presets.filter { it.dark == isDark && !it.contrast } }
            val chosen = if (isDark) look.dark else look.light
            Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                presets.chunked(3).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        row.forEach { preset ->
                            ThemeTile(preset, look.accent, preset.id == chosen, Modifier.weight(1f)) {
                                val next = if (preset.dark) look.copy(dark = preset.id) else look.copy(light = preset.id)
                                // show what was picked, also when the other lightness is on screen
                                choose(if (preset.dark == dark) next else next.copy(mode = if (preset.dark) ThemeMode.DARK.core else ThemeMode.LIGHT.core))
                            }
                        }
                        repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
            }
        }
    }
}

/** A small drawing of a set's real colours: canvas, a surface strip, two lines of text and an accent pill. */
@Composable
private fun ThemeTile(preset: Preset, accent: String, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val context = LocalContext.current
    val colors = remember(preset, accent) {
        val tokens = Themes.tokens(preset, accentFor(context, accent, preset.dark))
        listOf("canvas", "surface", "text", "text-2", "accent").map { Rgb.of(tokens.getValue(it))!!.color() }
    }
    val (canvas, surface, text, text2, fill) = colors
    val outline = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
    Column(
        modifier.selectable(selected = selected, role = Role.RadioButton, onClick = onClick).testTag(UiTags.setting("look-${preset.id}"))
            .semantics { contentDescription = "${preset.name}, ${if (preset.dark) "dark" else "light"} theme" },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(1.35f).clip(MaterialTheme.shapes.medium).border(if (selected) 2.dp else 1.dp, outline, MaterialTheme.shapes.medium)) {
            Canvas(Modifier.matchParentSize()) {
                val w = size.width; val h = size.height
                val round = CornerRadius(h * .05f)
                drawRect(canvas)
                drawRoundRect(surface, Offset(w * .08f, h * .12f), Size(w * .84f, h * .5f), CornerRadius(h * .1f))
                drawRoundRect(text, Offset(w * .16f, h * .24f), Size(w * .48f, h * .08f), round)
                drawRoundRect(text2, Offset(w * .16f, h * .42f), Size(w * .32f, h * .07f), round)
                drawRoundRect(fill, Offset(w * .08f, h * .72f), Size(w * .4f, h * .16f), CornerRadius(h * .08f))
            }
            if (selected) Box(Modifier.align(Alignment.BottomEnd).padding(5.dp).size(20.dp).background(MaterialTheme.colorScheme.primary, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.Check, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(14.dp))
            }
        }
        Text(preset.name, style = MaterialTheme.typography.labelMedium, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 4.dp))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AccentChooser(look: ThemePrefs, choose: (ThemePrefs) -> Unit) {
    val context = LocalContext.current
    val dark = shownDark(look)
    var custom by rememberSaveable { mutableStateOf(false) }
    val preset = remember(look.dark, look.light, dark) { Themes.resolve(if (dark) look.dark else look.light, dark) }
    fun fill(accent: String) = Rgb.of(Themes.tokens(preset, accent).getValue("accent"))!!.color()
    val dots = remember(preset) {
        buildList {
            add(Triple("", "Theme’s own", fill("")))
            Themes.accents.forEach { add(Triple(it.id, it.name, fill(it.id))) }
            if (supportsDynamicColor()) add(Triple(ThemePrefs.SYSTEM_ACCENT, "Phone", fill(accentFor(context, ThemePrefs.SYSTEM_ACCENT, preset.dark))))
        }
    }
    val own = look.accent.startsWith("#")
    Column(Modifier.settingAnchor(UiTags.setting("accent")).padding(horizontal = 16.dp, vertical = 10.dp)) {
        Text("Accent", style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.size(4.dp))
        FlowRow(Modifier.fillMaxWidth().selectableGroup()) {
            dots.forEach { (id, name, color) ->
                Dot(name, color, look.accent == id, UiTags.setting("accent-${id.ifEmpty { "own" }}")) { choose(look.copy(accent = id)) }
            }
            Dot("Custom", if (own) remember(preset, look.accent) { fill(look.accent) } else null, own, UiTags.setting("accent-custom")) { custom = true }
        }
    }
    if (custom) CustomAccentSheet(look.accent, onChoose = { choose(look.copy(accent = it)) }) { custom = false }
}

/** One accent. A null [color] is the custom one that was not chosen yet, drawn as every hue. */
@Composable
private fun Dot(name: String, color: Color?, selected: Boolean, tag: String, onClick: () -> Unit) {
    val wheel = remember { Brush.sweepGradient((0..6).map { Oklch(0.7, 0.14, it * 60.0).toRgb().color() }) }
    Box(
        Modifier.size(48.dp).selectable(selected = selected, role = Role.RadioButton, onClick = onClick).testTag(tag).semantics { contentDescription = "$name accent" },
        contentAlignment = Alignment.Center,
    ) {
        if (selected) Box(Modifier.size(40.dp).border(2.dp, MaterialTheme.colorScheme.onSurface, CircleShape))
        Box(Modifier.size(30.dp).clip(CircleShape).then(if (color != null) Modifier.background(color) else Modifier.background(wheel)), contentAlignment = Alignment.Center) {
            // the check is black or white, whichever reads on this dot
            if (selected && color != null) Icon(Icons.Outlined.Check, contentDescription = null, tint = if (color.luminanceIsHigh()) Studio.media.shade else Studio.media.text, modifier = Modifier.size(18.dp))
        }
    }
}

private fun Color.luminanceIsHigh(): Boolean {
    val rgb = Rgb((red * 255).toInt(), (green * 255).toInt(), (blue * 255).toInt())
    return contrast(rgb, Rgb(0, 0, 0)) >= contrast(rgb, Rgb(255, 255, 255))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CustomAccentSheet(current: String, onChoose: (String) -> Unit, onDismiss: () -> Unit) {
    val start = remember { Rgb.of(current) ?: Oklch(0.67, 0.14, 264.0).toRgb() }
    var hue by remember { mutableFloatStateOf(Oklch.of(start).h.toFloat()) }
    var text by remember { mutableStateOf(start.hex) }
    fun hueHex() = Oklch(0.67, 0.14, hue.toDouble()).toRgb().hex
    val typed = Rgb.of(text.trim())
    StudioSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, bottom = 16.dp).navigationBarsPadding()) {
            Text("Custom accent", style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
            Text("Keepfin keeps text readable whatever you pick.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(32.dp).background(typed?.color() ?: MaterialTheme.colorScheme.outlineVariant, CircleShape))
                Spacer(Modifier.width(12.dp))
                Slider(
                    value = hue, valueRange = 0f..359f,
                    onValueChange = { hue = it; text = hueHex() }, onValueChangeFinished = { onChoose(hueHex()) },
                    modifier = Modifier.weight(1f).testTag(UiTags.setting("accent-hue")).semantics { contentDescription = "Hue"; stateDescription = "${hue.toInt()} degrees" },
                )
            }
            OutlinedTextField(
                value = text, singleLine = true, label = { Text("Hex colour") }, isError = typed == null,
                onValueChange = { value ->
                    text = value
                    Rgb.of(value.trim())?.takeIf { value.trim().removePrefix("#").length == 6 }?.let { hue = Oklch.of(it).h.toFloat().coerceIn(0f, 359f); onChoose(it.hex) }
                },
                modifier = Modifier.fillMaxWidth().testTag(UiTags.setting("accent-hex")),
            )
            TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End).heightIn(min = 48.dp)) { Text("Done") }
        }
    }
}

@Composable
private fun <T> Choice(title: String, options: List<T>, selected: T, label: (T) -> String, tag: (T) -> String, onChoose: (T) -> Unit) {
    Column(Modifier.settingAnchor(UiTags.setting(title.lowercase())).padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text(title, style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.size(6.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            options.forEachIndexed { index, option ->
                SegmentedButton(
                    selected = selected == option, onClick = { onChoose(option) },
                    shape = SegmentedButtonDefaults.itemShape(index, options.size), modifier = Modifier.testTag(UiTags.setting(tag(option))),
                ) { Text(label(option), maxLines = 2, textAlign = TextAlign.Center) }
            }
        }
    }
}

/** Settings, Appearance, Player style: the same choice as the palette button in the full player header (the PC has both too). */
@Composable
private fun PlayerStyleRow(vm: StudioViewModel) {
    val styles = app.keepfin.ui.player.PlayerStyles.all
    Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
        Text("Player style", style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.size(8.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            styles.forEachIndexed { index, style ->
                SegmentedButton(
                    selected = vm.prefs.playerStyle == style.id, onClick = { vm.prefs.choosePlayerStyle(style.id) },
                    shape = SegmentedButtonDefaults.itemShape(index, styles.size), modifier = Modifier.testTag(UiTags.setting("player-style-${style.id}")),
                ) { Text(style.name, maxLines = 1) }
            }
        }
        Text(app.keepfin.ui.player.PlayerStyles.byId(vm.prefs.playerStyle).summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
    }
}
