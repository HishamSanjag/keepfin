package app.keepfin.ui.library

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.DownloadForOffline
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.RemoveCircleOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import app.keepfin.LibraryItem
import app.keepfin.core.places.ActionInput
import app.keepfin.core.places.ItemActions
import app.keepfin.core.places.PlaceInput
import app.keepfin.core.spaces.WhereWords as CoreWhere
import app.keepfin.server.ServerModeApi
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerRuntime
import app.keepfin.ui.server.KeepKind
import app.keepfin.ui.server.ServerKeepActions
import app.keepfin.ui.server.ServerMarks
import app.keepfin.ui.server.THIS_PHONE
import app.keepfin.ui.server.placeInput
import app.keepfin.where.WhereFilesSource
import app.keepfin.where.WhereWords
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The place actions of the item menu (plan FILES-AND-PLACES section 6): Keep on this phone, Get it on this phone, Remove from this phone and
// Where is it?, the same in every state. Whether each is on, and why not, is the shared core's (core/places/ItemActions); what they do is
// the server mode's (ServerModeApi). Only files the server confirms it holds can be removed: that is what "another place" means on the phone.

/** The marks of the server as screens read them, from its state. */
internal fun marksOf(state: ServerModeState?): ServerMarks {
    val connected = state?.connection != null
    return ServerMarks(
        connected, connected && !state!!.canStream, state?.waitingUpload.orEmpty(), state?.coming.orEmpty(), state?.notOnServer.orEmpty().mapTo(HashSet()) { it.itemId },
    )
}

/** What the core needs to decide the actions of [item]; null while no server is connected (the menu then has no place actions). */
@Composable
internal fun rememberPlaceFacts(item: LibraryItem, @Suppress("UNUSED_PARAMETER") where: WhereFilesSource?): PlaceInput? {
    val api = remember { ServerRuntime.api() } ?: return null
    val state by api.state.collectAsState()
    return if (state.connection == null) null else placeInput(marksOf(state), item.id, item.remote)
}

internal fun placeActions(ui: LibraryUi, item: LibraryItem, facts: PlaceInput): List<ItemAction> {
    val api = ServerRuntime.api()
    val kept = ServerKeepActions.isKept(KeepKind.Item, item.id)
    val core = ItemActions.itemActions(ActionInput(facts, kept), THIS_PHONE).associateBy { it.id }
    fun entry(id: String, icon: androidx.compose.ui.graphics.vector.ImageVector, run: () -> Unit): ItemAction {
        val a = core.getValue(id)
        return ItemAction(id, a.label, icon, a.enabled, a.reason, run = run)
    }
    return listOf(
        entry("keep", Icons.Outlined.DownloadForOffline) { ServerKeepActions.set(KeepKind.Item, item.id, !kept) },
        entry("get", Icons.Outlined.FileDownload) {
            api?.let { a -> ui.vm.say("Getting “${item.title}” on this phone…"); thread(isDaemon = true, name = "keepfin-get") { runCatching { a.getItems(listOf(item.id)) } } }
        },
        entry("remove", Icons.Outlined.RemoveCircleOutline) {
            api?.let { a ->
                thread(isDaemon = true, name = "keepfin-remove") {
                    val out = runCatching { a.removeFromPhone(listOf(item.id)) }.getOrNull()
                    ui.vm.say(if (out != null && out.removed > 0) "Removed “${item.title}” from this phone. It is still on your server." else "“${item.title}” was not removed: the server must confirm it holds it.")
                }
            }
        },
        entry("where", Icons.Outlined.Devices) { ui.sheet(LibrarySheet.Where(item)) },
    )
}

object WhereItemTags {
    const val DIALOG = "where-item-dialog"
    fun row(index: Int) = "where-item-row-$index"
}

/** The places that hold [item], each with its state: this phone, your server, paired devices and copies. */
@Composable
internal fun WhereItemDialog(where: WhereFilesSource?, item: LibraryItem, onDismiss: () -> Unit) {
    val api: ServerModeApi? = remember { ServerRuntime.api() }
    val state = api?.state?.collectAsState()?.value
    val places by produceState<List<Pair<String, String?>>>(emptyList(), item.id, where, state?.waitingUpload, state?.connection) {
        value = withContext(Dispatchers.IO) {
            val out = ArrayList<Pair<String, String?>>()
            val others = runCatching { where?.placesOf(item.id).orEmpty() }.getOrDefault(emptyList())
            if (!item.remote) out.add(THIS_PHONE.replaceFirstChar { it.uppercase() } to null)
            // the placements include the server ("Your server"), with its state
            for (p in others) if (!p.thisDevice) out.add(p.name to (if (p.offline) (if (p.name == CoreWhere.SERVER_NAME) "off" else "offline") else null))
            out
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text("Where is it?") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()).testTag(WhereItemTags.DIALOG), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(item.title, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (places.isEmpty()) Text("No place is known to hold it.", style = MaterialTheme.typography.bodyLarge)
                places.forEachIndexed { i, (name, note) ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).testTag(WhereItemTags.row(i)), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(if (name == CoreWhere.SERVER_NAME) Icons.Outlined.Cloud else if (name.equals(THIS_PHONE, true)) Icons.Outlined.PhoneAndroid else Icons.Outlined.Devices, contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(name + (note?.let { " ($it)" } ?: ""), style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) { Text("Close") } },
    )
}
