package app.keepfin.ui.settings

import android.content.ClipData
import android.content.ClipboardManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.keepfin.core.layout.HeaderStyle
import app.keepfin.core.layout.LayoutJson
import app.keepfin.core.layout.Look
import app.keepfin.core.layout.LookCode
import app.keepfin.core.layout.Looks
import app.keepfin.core.layout.PageState
import app.keepfin.core.theme.ThemePrefs
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.RowSeparator
import app.keepfin.ui.components.SettingsGroup
import app.keepfin.ui.components.settingAnchor
import app.keepfin.ui.media.CardChoices
import app.keepfin.ui.media.phoneHeader
import app.keepfin.ui.media.sizeName

/** A page's choices in words, for the list of pages. */
internal fun pageWords(state: PageState): String {
    val list = state.list
    if (list == null) {
        val shown = state.layout.sections.count { it.visible }
        val hidden = state.layout.sections.size - shown
        return "$shown ${if (shown == 1) "section" else "sections"}" + if (hidden > 0) ", $hidden hidden" else ""
    }
    return listOfNotNull(
        list.style.label, list.sort.label + if (list.reverse) ", reversed" else "", sizeName(list.size),
        "Small top".takeIf { phoneHeader(list.header) == HeaderStyle.Slim && state.page.wire in setOf("album", "artist", "playlist") },
    ).joinToString(" · ")
}

/** Settings, Appearance, Look: a finished way to arrange every page, to start from. */
@Composable
internal fun LookGroup(vm: StudioViewModel) {
    val pages = vm.prefs.pages
    val all = pages.all()
    val now = Looks.of(all, true)
    fun choose(look: Look) {
        if (look == now) return
        val before = pages.all()
        pages.setAll(Looks.pages(look, true))
        vm.say("Look: ${look.label}", "Undo") { pages.setAll(before) }
    }
    SettingsGroup("", tag = UiTags.setting("looks")) {
        Column(Modifier.settingAnchor(UiTags.setting("look")).padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text("Look", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.semantics { heading() })
            Text(now?.summary ?: "Your own arrangement", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("look-now"))
            Column(Modifier.padding(top = 8.dp).selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Look.entries.chunked(2).forEach { pair ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        pair.forEach { look -> LookTile(look, look == now, Modifier.weight(1f)) { choose(look) } }
                    }
                }
            }
        }
        RowSeparator()
        CardChoices(vm.prefs, Modifier.settingAnchor(UiTags.setting("card-size")).padding(horizontal = 16.dp, vertical = 8.dp))
    }
}

/** A small drawing of a look: what its Home leads with. */
@Composable
private fun LookTile(look: Look, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val ink = colors.onSurfaceVariant.copy(alpha = .55f)
    val accent = colors.primary
    Surface(
        shape = MaterialTheme.shapes.medium, color = if (selected) colors.primaryContainer else colors.surfaceContainerHigh,
        border = if (selected) BorderStroke(2.dp, colors.primary) else null,
        modifier = modifier.selectable(selected, role = Role.RadioButton, onClick = onClick).testTag(UiTags.setting("look-${look.wire}")),
    ) {
        Column(Modifier.padding(10.dp)) {
            Canvas(Modifier.fillMaxWidth().aspectRatio(2.2f)) {
                val w = size.width
                val h = size.height
                fun box(x: Float, y: Float, width: Float, height: Float, color: androidx.compose.ui.graphics.Color = ink) =
                    drawRoundRect(color, Offset(x * w, y * h), Size(width * w, height * h), CornerRadius(h * .05f))
                box(0f, 0f, .3f, .07f, accent)
                when (look) {
                    Look.Standard -> { repeat(3) { box(it * .345f, .16f, .31f, .34f) }; repeat(4) { box(it * .26f, .6f, .22f, .4f) } }
                    Look.Music -> { repeat(2) { box(it * .51f, .16f, .49f, .18f) }; repeat(4) { box(it * .26f, .42f, .22f, .34f) }; box(0f, .85f, 1f, .1f) }
                    Look.Video -> { box(0f, .16f, .65f, .84f); repeat(2) { box(.69f, .16f + it * .44f, .31f, .4f) } }
                    Look.Compact -> repeat(6) { box(0f, .16f + it * .145f, if (it % 2 == 0) 1f else .78f, .08f) }
                }
            }
            Text(look.label, style = MaterialTheme.typography.labelLarge, maxLines = 2, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

/** Settings, Appearance, Pages: what each page is set to, with its lock; and the whole look as one line of text to keep or send. */
@Composable
internal fun PagesGroup(vm: StudioViewModel) {
    val pages = vm.prefs.pages
    val all = pages.all()
    var pasting by rememberSaveable { mutableStateOf(false) }
    val context = LocalContext.current
    SettingsGroup("", tag = UiTags.setting("pages-group")) {
        Text(
            "Pages", style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.settingAnchor(UiTags.setting("pages")).fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp).semantics { heading() },
        )
        all.forEach { state ->
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).padding(vertical = 4.dp)) {
                    Text(state.page.label, style = MaterialTheme.typography.bodyMedium)
                    Text(pageWords(state), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { pages.setLocked(state.page, locked = !state.locked) }, modifier = Modifier.testTag(UiTags.setting("lock-${state.page.wire}"))) {
                    if (state.locked) Icon(Icons.Outlined.Lock, contentDescription = "Unlock ${state.page.label}", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    else Icon(Icons.Outlined.LockOpen, contentDescription = "Lock ${state.page.label}", tint = MaterialTheme.colorScheme.primary)
                }
            }
        }
        TextButton(
            onClick = pages::lockAll,
            modifier = Modifier.settingAnchor(UiTags.setting("lock-all")).padding(horizontal = 4.dp).heightIn(min = 48.dp).testTag(UiTags.setting("lock-all")),
        ) { Text("Lock all pages") }
        TextButton(
            onClick = {
                val undo = pages.resetAll()
                vm.say("Every page is back to its default", "Undo") { undo() }
            },
            modifier = Modifier.settingAnchor(UiTags.setting("reset-all")).padding(horizontal = 4.dp).heightIn(min = 48.dp).testTag(UiTags.setting("reset-all")),
        ) { Text("Reset all pages") }
        RowSeparator()
        Column(Modifier.settingAnchor(UiTags.setting("share-look")).fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text("Share your look", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.semantics { heading() })
            Text("One line of text with your theme, cards and pages. Send it, or paste one here.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = {
                        val code = LookCode.write(ThemePrefs.write(vm.prefs.look), LayoutJson.writeCardPrefs(vm.prefs.cardPrefs), pages.all())
                        context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Keepfin look", code))
                        vm.say("Look code copied")
                    },
                    modifier = Modifier.heightIn(min = 48.dp).testTag(UiTags.setting("copy-look")),
                ) { Text("Copy code") }
                OutlinedButton(onClick = { pasting = true }, modifier = Modifier.heightIn(min = 48.dp).testTag(UiTags.setting("paste-look"))) { Text("Paste code") }
            }
        }
    }
    if (pasting) PasteLook(vm) { pasting = false }
}

/** Takes a look code; a text that is none changes nothing and says so. */
@Composable
private fun PasteLook(vm: StudioViewModel, onDismiss: () -> Unit) {
    var code by rememberSaveable { mutableStateOf("") }
    var unread by rememberSaveable { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Paste a look code") },
        text = {
            Column {
                OutlinedTextField(
                    value = code, onValueChange = { code = it; unread = false }, label = { Text("Look code") }, maxLines = 4, isError = unread,
                    modifier = Modifier.fillMaxWidth().testTag("look-code-field"),
                )
                Spacer(Modifier.size(4.dp))
                Text(
                    if (unread) "This is not a look code Keepfin can read. Nothing was changed." else "A look code starts with KF1-.",
                    style = MaterialTheme.typography.bodySmall, color = if (unread) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.testTag("look-code-message"),
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = code.isNotBlank(),
                onClick = {
                    val parts = LookCode.read(code, true)
                    if (parts == null) { unread = true; return@TextButton }
                    val look = vm.prefs.look
                    val cards = vm.prefs.cardPrefs
                    val pages = vm.prefs.pages.all()
                    vm.prefs.chooseLook(ThemePrefs.read(parts.theme))
                    vm.prefs.chooseCardPrefs(LayoutJson.readCardPrefs(parts.cards))
                    vm.prefs.pages.setAll(parts.pages)
                    vm.say("Look applied", "Undo") { vm.prefs.chooseLook(look); vm.prefs.chooseCardPrefs(cards); vm.prefs.pages.setAll(pages) }
                    onDismiss()
                },
                modifier = Modifier.testTag("look-code-use"),
            ) { Text("Use it") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
