package app.keepfin.ui.settings

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.core.places.FreeUpWords
import app.keepfin.server.RemoveOutcome
import app.keepfin.server.ServerModeApi
import app.keepfin.ui.components.SettingsGroup
import app.keepfin.ui.components.SupportingText
import app.keepfin.ui.server.THIS_PHONE
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

object FreeUpTags {
    const val GROUP = "free-up-group"
    const val BUTTON = "free-up-button"
    const val NOTHING = "free-up-nothing"
    const val CONFIRM = "free-up-confirm"
    const val CONFIRM_TEXT = "free-up-confirm-text"
    const val CANCEL = "free-up-cancel"
    const val DONE = "free-up-done"
}

/** "Free up space on this phone": says first how much it frees; removes every file the server confirms it holds, except the kept ones. */
@Composable
fun FreeUpGroup(api: ServerModeApi) {
    val state by api.state.collectAsStateWithLifecycle()
    if (state.connection == null || state.paused) return
    val scope = rememberCoroutineScope()
    var plan by remember { mutableStateOf<RemoveOutcome?>(null) }
    var asking by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf<String?>(null) }
    var checking by remember { mutableStateOf(true) }
    LaunchedEffect(state.canStream, done) {
        checking = true
        plan = withContext(Dispatchers.IO) { runCatching { api.freeUp(apply = false) }.getOrNull() }
        checking = false
    }
    SettingsGroup("Free up space", tag = FreeUpTags.GROUP) {
        val p = plan
        if (!checking && (p == null || p.removed == 0)) SupportingText(FreeUpWords.NOTHING, Modifier.testTag(FreeUpTags.NOTHING))
        done?.let { SupportingText(it, Modifier.testTag(FreeUpTags.DONE)) }
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            OutlinedButton(onClick = { asking = true }, enabled = p != null && p.removed > 0, modifier = Modifier.heightIn(min = 48.dp).testTag(FreeUpTags.BUTTON)) { Text(FreeUpWords.button(THIS_PHONE)) }
        }
    }
    val p = plan
    if (asking && p != null) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text(FreeUpWords.button(THIS_PHONE) + "?") },
            text = { Text(FreeUpWords.confirm(p.bytes, hasServer = true), Modifier.testTag(FreeUpTags.CONFIRM_TEXT)) },
            dismissButton = { TextButton(onClick = { asking = false }, modifier = Modifier.heightIn(min = 48.dp).testTag(FreeUpTags.CANCEL)) { Text("Cancel") } },
            confirmButton = {
                TextButton(
                    onClick = {
                        asking = false
                        scope.launch(Dispatchers.IO) { runCatching { api.freeUp(apply = true) }.getOrNull()?.let { done = FreeUpWords.done(it.bytes, it.removed.toLong()) } }
                    },
                    modifier = Modifier.heightIn(min = 48.dp).testTag(FreeUpTags.CONFIRM),
                ) { Text(FreeUpWords.button(THIS_PHONE)) }
            },
        )
    }
}
