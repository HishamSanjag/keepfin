package app.keepfin.ui.server

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CloudUpload
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.ItemQuery
import app.keepfin.server.ServerModeApi
import app.keepfin.server.ServerRuntime
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.settings.SettingsCategory
import app.keepfin.ui.settings.SettingsTarget
import app.keepfin.ui.theme.Studio
import kotlin.concurrent.thread

// What the rest of the app shows of server mode: the names of kept things, the status chip, and "Always on this phone" in the menus.

/** The library's names for the keep list and its picker. */
@Composable
fun rememberKeepNames(vm: StudioViewModel): KeepNames = remember(vm) {
    KeepNames(
        nameOf = { kind, id ->
            when (kind) {
                KeepKind.Space -> vm.engine.settings.value.library.folderSpaces.firstOrNull { it.id == id }?.name
                KeepKind.Playlist -> vm.lib.library.value.playlists.firstOrNull { it.id == id }?.name
                KeepKind.Item -> vm.lib.browse.item(id)?.title
            }
        },
        choices = {
            val spaces = vm.engine.settings.value.library.folderSpaces.map { s ->
                val count = runCatching { vm.lib.browse.count(ItemQuery(spaces = listOf(s.id))) }.getOrDefault(0)
                KeepChoice(KeepKind.Space, s.id, s.name, "$count ${if (count == 1) "item" else "items"}")
            }
            val lists = vm.lib.library.value.playlists.map { p -> KeepChoice(KeepKind.Playlist, p.id, p.name, "${p.itemIds.size} ${if (p.itemIds.size == 1) "item" else "items"}") }
            spaces + lists
        },
    )
}

object ServerChipTags {
    const val CHIP = "server-chip"
}

/** The status chip, floating above the bottom of the content so that it never moves the page: only while the server is off, syncing, or has ended this phone's sign-in. */
@Composable
fun ServerChipHost(vm: StudioViewModel, modifier: Modifier = Modifier) {
    val api = rememberServerApi() ?: return
    val state by api.state.collectAsStateWithLifecycle()
    val chip = chipFor(state) ?: return
    ServerChip(chip, onClick = { vm.openSettings(SettingsTarget(SettingsCategory.SERVER)) }, modifier)
}

@Composable
fun ServerChip(chip: ChipView, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val (container, content) = when (chip.tone) {
        ChipTone.Warning -> Studio.colors.raised to scheme.onSurface
        ChipTone.Busy -> scheme.secondaryContainer to scheme.onSecondaryContainer
        ChipTone.Danger -> scheme.errorContainer to scheme.onErrorContainer
    }
    Surface(
        onClick = onClick, shape = RoundedCornerShape(24.dp), color = container, contentColor = content, shadowElevation = 3.dp,
        border = BorderStroke(1.dp, Studio.colors.separator),
        modifier = modifier.widthIn(max = 360.dp).heightIn(min = 48.dp).testTag(ServerChipTags.CHIP).semantics { role = Role.Button; contentDescription = "${chip.label}. Open server settings." },
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            when (chip.tone) {
                ChipTone.Busy -> CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = content)
                ChipTone.Warning -> Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = Studio.colors.warning, modifier = Modifier.size(20.dp))
                ChipTone.Danger -> Icon(Icons.Outlined.ErrorOutline, contentDescription = null, modifier = Modifier.size(20.dp))
            }
            Text(chip.label, style = MaterialTheme.typography.labelLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** "Always on this phone" for a space, a playlist or an item: reads and writes the keep rules of the connected server. */
object ServerKeepActions {
    private fun api(): ServerModeApi? = ServerRuntime.api()?.takeIf { it.state.value.connection != null }

    fun available(): Boolean = api() != null

    fun isKept(kind: KeepKind, id: String, api: ServerModeApi? = api()): Boolean = api?.keepRules()?.has(kind, id) == true

    /** Turns the choice on or off; the rules are written off the main thread. */
    fun set(kind: KeepKind, id: String, on: Boolean, api: ServerModeApi? = api()) {
        api ?: return
        thread(isDaemon = true, name = "keepfin-server-keep") { runCatching { api.setKeepRules(api.keepRules().with(kind, id, on)) } }
    }

    fun label(kept: Boolean) = if (kept) "Stop keeping on this phone" else "Always on this phone"
}

/** The menu entry of a space or playlist menu; nothing while no server is connected. */
@Composable
fun AlwaysOnThisPhoneMenuItem(kind: KeepKind, id: String, onDone: () -> Unit) {
    val api = rememberServerApi()?.takeIf { it.state.collectAsStateWithLifecycle().value.connection != null } ?: return
    val kept = remember(id, api) { ServerKeepActions.isKept(kind, id, api) }
    DropdownMenuItem(
        text = { Text(ServerKeepActions.label(kept)) },
        leadingIcon = { Icon(Icons.Outlined.DownloadForOffline, contentDescription = null) },
        onClick = { onDone(); ServerKeepActions.set(kind, id, !kept, api) },
        modifier = Modifier.heightIn(min = 48.dp).testTag(AlwaysTags.menu(kind, id)),
    )
}

object AlwaysTags {
    fun menu(kind: KeepKind, id: String) = "always-on-this-phone-${kind.name.lowercase()}-$id"
}

/** What the library rows show of the server: whether it is connected, whether it can be reached now, and which items still wait to go up. */
class ServerMarks(val connected: Boolean = false, val offline: Boolean = false, val waitingUpload: Set<String> = emptySet())

val LocalServerMarks = androidx.compose.runtime.compositionLocalOf { ServerMarks() }

object ServerMarkTags {
    fun onServer(id: String) = "server-mark-on-server-$id"
    fun upload(id: String) = "server-mark-upload-$id"
    fun waitingLine(id: String) = "server-mark-waiting-line-$id"
}

@Composable
fun ProvideServerMarks(content: @Composable () -> Unit) {
    val api = rememberServerApi()
    val state = api?.state?.collectAsStateWithLifecycle()?.value
    val connected = state?.connection != null
    val offline = connected && !state!!.canStream
    val marks = remember(connected, offline, state?.waitingUpload) { ServerMarks(connected, offline, state?.waitingUpload.orEmpty()) }
    androidx.compose.runtime.CompositionLocalProvider(LocalServerMarks provides marks, content)
}

/** The small mark at the end of a library row: "on the server" for a file this phone does not hold, "waiting to upload" for one only this phone holds. */
@Composable
fun ServerRowMark(itemId: String, remote: Boolean) {
    val marks = LocalServerMarks.current
    if (!marks.connected) return
    when {
        remote -> Icon(
            Icons.Outlined.Cloud, contentDescription = "On the server", tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 6.dp).size(16.dp).testTag(ServerMarkTags.onServer(itemId)),
        )
        itemId in marks.waitingUpload -> Icon(
            Icons.Outlined.CloudUpload, contentDescription = "Waiting to upload", tint = Studio.colors.warning,
            modifier = Modifier.padding(horizontal = 6.dp).size(16.dp).testTag(ServerMarkTags.upload(itemId)),
        )
    }
}

/** The line under a row: what the mark means, in words. Null when there is nothing to say. */
fun serverRowLine(marks: ServerMarks, itemId: String, remote: Boolean): String? = when {
    !marks.connected -> null
    remote -> if (marks.offline) "On the server · plays when connected" else "On the server"
    itemId in marks.waitingUpload -> if (marks.offline) "Only on this phone · sent when the server is back" else "Only on this phone · sending to the server"
    else -> null
}

@Composable
fun ServerRowLine(itemId: String, remote: Boolean, modifier: Modifier = Modifier) {
    val text = serverRowLine(LocalServerMarks.current, itemId, remote) ?: return
    Text(
        text, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = modifier.padding(top = 1.dp).testTag(ServerMarkTags.waitingLine(itemId)),
    )
}

object OnThisPhoneTags {
    const val CHIP = "filter-on-this-phone"
}

/** The "On this phone" filter of a library list: only the items whose file is here. Offered while a server is connected, since only then the list holds files that live elsewhere. */
@Composable
fun OnThisPhoneChip(selected: Boolean, onChange: (Boolean) -> Unit) {
    if (!LocalServerMarks.current.connected) return
    androidx.compose.foundation.layout.Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        app.keepfin.ui.components.FilterPill("On this phone", selected, { onChange(!selected) }, Modifier.testTag(OnThisPhoneTags.CHIP))
    }
}