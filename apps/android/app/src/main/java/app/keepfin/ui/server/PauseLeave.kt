package app.keepfin.ui.server

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import app.keepfin.core.places.Dialog
import app.keepfin.core.places.LinkWords
import app.keepfin.server.OnlyOnServer
import app.keepfin.server.ServerModeApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Pause using the server and Leave the server (plan FILES-AND-PLACES section 8). The dialogs' words and the counts they name are real: the
// shared core words them, the server mode counts the items only the server holds. Nothing is ever deleted from the phone by either.

object PauseLeaveTags {
    const val PAUSE = "pause-dialog"
    const val PAUSE_PRIMARY = "pause-primary"
    const val PAUSE_NOW = "pause-now"
    const val PAUSE_CANCEL = "pause-cancel"
    const val LEAVE = "leave-dialog"
    const val LEAVE_CONFIRM = "leave-confirm"
    const val LEAVE_CANCEL = "leave-cancel"
    const val LEAVE_ERROR = "leave-error"
}

/** The words of the two dialogs that are not in the shared core. */
internal object PauseLeaveWords {
    fun notFetched(n: Int): String = (if (n == 1) "1 file" else "$n files") + " could not be fetched; the server stays connected."
}

/** "pause" and "leave" are the two dialogs; [onClose] is called when one ends. */
@Composable
fun PauseLeaveDialog(api: ServerModeApi, which: String, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val facts by produceState<Pair<OnlyOnServer, Long>?>(null, which) { value = withContext(Dispatchers.IO) { runCatching { api.onlyOnServer() to api.heldHere() }.getOrDefault(OnlyOnServer() to 0L) } }
    val f = facts ?: return
    if (which == "pause") {
        val d = LinkWords.pauseDialog(f.first.items, sizeText(f.first.bytes), THIS_PHONE)
        DialogOf("Pause using the server?", d, PauseLeaveTags.PAUSE, busy, problem, onClose,
            primaryTag = PauseLeaveTags.PAUSE_PRIMARY, secondaryTag = PauseLeaveTags.PAUSE_NOW, cancelTag = PauseLeaveTags.PAUSE_CANCEL,
            onPrimary = {
                busy = true
                problem = null
                scope.launch(Dispatchers.IO) {
                    // with items only on the server the first button brings them here first, then pauses
                    val left = if (f.first.items > 0) runCatching { api.getOnlyOnServer() }.onFailure { problem = it.message ?: "That did not work." }.getOrNull() else 0
                    // files that did not all arrive: the phone stays connected (pausing now would strand them) and says how many
                    if (left != null && left > 0) problem = PauseLeaveWords.notFetched(left)
                    else if (left != null) { api.pause(); onClose() }
                    busy = false
                }
            },
            onSecondary = { scope.launch(Dispatchers.IO) { api.pause(); onClose() } },
        )
    } else {
        val d = LinkWords.leaveDialog(f.second, f.first.items, THIS_PHONE)
        DialogOf("Leave the server?", d, PauseLeaveTags.LEAVE, busy, problem, onClose,
            primaryTag = PauseLeaveTags.LEAVE_CONFIRM, secondaryTag = "", cancelTag = PauseLeaveTags.LEAVE_CANCEL,
            onPrimary = {
                busy = true
                problem = null
                scope.launch(Dispatchers.IO) {
                    val e = runCatching { api.leave() }.getOrElse { it.message ?: "That did not work." }
                    busy = false
                    if (e == null) onClose() else problem = e
                }
            },
            onSecondary = {},
        )
    }
}

@Composable
private fun DialogOf(
    title: String, d: Dialog, tag: String, busy: Boolean, problem: String?, onClose: () -> Unit,
    primaryTag: String, secondaryTag: String, cancelTag: String, onPrimary: () -> Unit, onSecondary: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        title = { Text(title) },
        text = {
            Column(Modifier.testTag(tag)) {
                Text(d.message)
                problem?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag(PauseLeaveTags.LEAVE_ERROR)) }
            }
        },
        confirmButton = { TextButton(onClick = onPrimary, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag(primaryTag)) { Text(d.primary) } },
        dismissButton = {
            Column {
                d.secondary?.let { TextButton(onClick = onSecondary, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag(secondaryTag)) { Text(it) } }
                d.cancel?.let { TextButton(onClick = onClose, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp).testTag(cancelTag)) { Text(it) } }
            }
        },
    )
}
