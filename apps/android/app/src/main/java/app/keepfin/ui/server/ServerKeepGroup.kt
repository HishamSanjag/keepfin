package app.keepfin.ui.server

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.keepfin.server.KeepRules
import app.keepfin.server.KeepUsage
import app.keepfin.server.ServerModeApi
import app.keepfin.server.ServerModeState
import app.keepfin.server.defaultAutoCap
import app.keepfin.ui.components.Pane
import app.keepfin.ui.components.SupportingText
import app.keepfin.ui.components.SwitchRow
import app.keepfin.ui.theme.Studio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val GB = 1024L * 1024 * 1024
private const val MAX_AUTO_GB = 100f

/** A space or playlist the person can keep: what the "Keep a space or playlist…" list offers. */
class KeepChoice(val kind: KeepKind, val id: String, val name: String, val detail: String)

/** Where the names of kept things come from (the library). Every call may block: it runs off the main thread. */
class KeepNames(
    val nameOf: (KeepKind, String) -> String?,
    val choices: () -> List<KeepChoice>,
)

object ServerKeepTags {
    const val GROUP = "server-keep"
    const val BAR = "server-keep-bar"
    const val CHOSEN = "server-keep-chosen"
    const val AUTO = "server-keep-auto"
    const val ADD = "server-keep-add"
    const val SLIDER = "server-keep-slider"
    const val CAP = "server-keep-cap"
    const val EVERYTHING = "server-keep-everything"
    const val PICKER = "server-keep-picker"
    fun remove(kind: KeepKind, id: String) = "server-keep-remove-${kind.name.lowercase()}-$id"
    fun pick(kind: KeepKind, id: String) = "server-keep-pick-${kind.name.lowercase()}-$id"
}

/**
 * "On this phone" (option C of the plan): how much of the server's files this phone holds, split into what the person chose and what the
 * automatic part keeps, the things always kept, and the size of the automatic part.
 */
@Composable
fun ServerKeepGroup(api: ServerModeApi, state: ServerModeState, names: KeepNames) {
    val scope = rememberCoroutineScope()
    var rules by remember { mutableStateOf<KeepRules?>(null) }
    LaunchedEffect(api) { rules = withContext(Dispatchers.IO) { api.keepRules() } }
    val current = rules ?: return
    val usage by produceState(KeepUsage(), current, state.status.lastSyncAt, state.status.pending) { value = withContext(Dispatchers.IO) { runCatching { api.keepUsage() }.getOrDefault(KeepUsage()) } }
    var picking by remember { mutableStateOf(false) }
    fun change(next: KeepRules) {
        rules = next
        scope.launch(Dispatchers.IO) { runCatching { api.setKeepRules(next) } }
    }
    val cap = current.autoCapBytes ?: defaultAutoCap(usage.freeBytes)
    val capGb = (cap / GB).toFloat().coerceIn(0f, MAX_AUTO_GB)

    Column(Modifier.fillMaxWidth().testTag(ServerKeepTags.GROUP)) {
        Heading("On this phone")
        UsageCard(usage)
        Heading(app.keepfin.core.places.Vocabulary.keepOn("this phone"))
        Pane(Modifier.padding(horizontal = 0.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 4.dp)) {
            val kept = current.kept()
            for ((kind, id) in kept) KeptRow(kind, id, names, onRemove = { change(current.with(kind, id, false)) })
            if (kept.isEmpty()) SupportingText("Nothing yet. Keep a space or a playlist here whatever its size.")
            Row(
                Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = { picking = true }).padding(horizontal = 16.dp).testTag(ServerKeepTags.ADD),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(Icons.Outlined.Add, contentDescription = null, tint = Studio.colors.accentText)
                Text("Keep a space or playlist…", style = MaterialTheme.typography.bodyLarge, color = Studio.colors.accentText)
            }
        }
        Heading("Automatic")
        Pane(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
            var slider by remember(current.autoCapBytes, capGb) { mutableFloatStateOf(capGb) }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Use up to", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text(if (slider.toInt() == 0) "Off" else "${slider.toInt()} GB", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag(ServerKeepTags.CAP))
            }
            Slider(
                value = slider, onValueChange = { slider = it }, valueRange = 0f..MAX_AUTO_GB,
                onValueChangeFinished = { change(current.copy(autoCapBytes = slider.toInt() * GB)) },
                enabled = !current.everything,
                modifier = Modifier.heightIn(min = 48.dp).testTag(ServerKeepTags.SLIDER).semantics { contentDescription = "Automatic size in gigabytes"; stateDescription = if (slider.toInt() == 0) "Off" else "${slider.toInt()} GB" },
            )
            Text(keepWords(current), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(8.dp))
        Pane(contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 4.dp)) {
            SwitchRow(
                "Keep every file on this phone", current.everything, { change(current.copy(everything = it)) },
                subtitle = "Needs room for the whole library. Off keeps only what is chosen above and the automatic part.", tag = ServerKeepTags.EVERYTHING,
            )
        }
    }
    if (picking) KeepPicker(names, current, onPick = { kind, id -> change(current.with(kind, id, true)); picking = false }, onDismiss = { picking = false })
}

@Composable
private fun Heading(text: String) {
    Text(
        text, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 6.dp).semantics { heading() },
    )
}

@Composable
private fun UsageCard(usage: KeepUsage) {
    val total = usage.chosenBytes + usage.autoBytes
    val denominator = maxOf(total, usage.capBytes + usage.chosenBytes, 1L).toFloat()
    Pane(contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Files kept", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text(sizeText(total), style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(10.dp))
        Row(
            Modifier.fillMaxWidth().height(10.dp).clip(MaterialTheme.shapes.extraSmall).background(MaterialTheme.colorScheme.surfaceVariant).testTag(ServerKeepTags.BAR)
                .semantics { contentDescription = "You chose ${sizeText(usage.chosenBytes)}, automatic ${sizeText(usage.autoBytes)}" },
        ) {
            val chosen = usage.chosenBytes / denominator
            val auto = usage.autoBytes / denominator
            if (chosen > 0f) Box(Modifier.weight(chosen).height(10.dp).background(MaterialTheme.colorScheme.primary))
            if (auto > 0f) Box(Modifier.weight(auto).height(10.dp).background(MaterialTheme.colorScheme.primary.copy(alpha = .45f)))
            val rest = 1f - chosen - auto
            if (rest > 0f) Spacer(Modifier.weight(rest))
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Legend(MaterialTheme.colorScheme.primary, "You chose · ${sizeText(usage.chosenBytes)}", ServerKeepTags.CHOSEN)
            Legend(MaterialTheme.colorScheme.primary.copy(alpha = .45f), "Automatic · ${sizeText(usage.autoBytes)}", ServerKeepTags.AUTO)
        }
    }
}

@Composable
private fun Legend(color: androidx.compose.ui.graphics.Color, text: String, tag: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(10.dp).clip(RoundedCornerShape(50)).background(color))
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag(tag))
    }
}

@Composable
private fun KeptRow(kind: KeepKind, id: String, names: KeepNames, onRemove: () -> Unit) {
    val name by produceState<String?>(null, kind, id) { value = withContext(Dispatchers.IO) { runCatching { names.nameOf(kind, id) }.getOrNull() } }
    val label = name ?: kind.label
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(Icons.Outlined.DownloadForOffline, contentDescription = null, tint = Studio.colors.accentText, modifier = Modifier.size(20.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(kind.label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        TextButton(
            onClick = onRemove, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerKeepTags.remove(kind, id)).semantics { contentDescription = "Stop keeping $label" },
        ) { Text("Remove", color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@Composable
private fun KeepPicker(names: KeepNames, rules: KeepRules, onPick: (KeepKind, String) -> Unit, onDismiss: () -> Unit) {
    val all by produceState<List<KeepChoice>?>(null) { value = withContext(Dispatchers.IO) { runCatching { names.choices() }.getOrDefault(emptyList()) } }
    val open = all?.filter { !rules.has(it.kind, it.id) }
    AlertDialog(
        onDismissRequest = onDismiss, modifier = Modifier.testTag(ServerKeepTags.PICKER),
        title = { Text("Keep on this phone") },
        text = {
            when {
                open == null -> Text("Looking…")
                open.isEmpty() -> Text("Every space and playlist is already kept.")
                else -> LazyColumn(Modifier.heightIn(max = 360.dp)) {
                    items(open, key = { it.kind.name + it.id }) { choice ->
                        Column(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable { onPick(choice.kind, choice.id) }.padding(vertical = 8.dp).testTag(ServerKeepTags.pick(choice.kind, choice.id))) {
                            Text(choice.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            Text("${choice.kind.label} · ${choice.detail}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) { Text("Close") } },
    )
}
