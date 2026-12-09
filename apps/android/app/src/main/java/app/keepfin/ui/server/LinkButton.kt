package app.keepfin.ui.server

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.keepfin.server.ServerConnectionInfo
import kotlinx.coroutines.withContext
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.core.places.LinkWords
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeApi
import app.keepfin.ui.StudioSheet
import app.keepfin.ui.theme.Studio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

// The account button of the top bar: the person's picture with a small status dot; it and the status pill under the title (StatusPill.kt)
// open a sheet with who you are, how you are connected and what you can do. The words come from [linkViewFor] and match the Windows app. Signing in again and connecting open Settings › Server, where
// the Connect screen lives; the page there offers the same buttons.

object LinkTags {
    const val BUTTON = "link-button"
    const val DOT = "link-dot"
    const val SHEET = "link-sheet"
    const val STATE = "link-state"
    const val SYNCED = "link-synced"
    const val SYNC_NOW = "link-sync-now"
    const val SETTINGS = "link-settings"
    const val PAUSE = "link-pause"
    const val LEAVE = "link-leave"
    const val RESUME = "link-resume"
    const val SIGN_IN = "link-sign-in"
    const val FORGET = "link-forget"
    const val CONNECT = "link-connect"
}

/** The button for the running server link; nothing while there is no link to show (previews). */
@Composable
fun LinkButton(onOpenServerSettings: () -> Unit, modifier: Modifier = Modifier) {
    val api = rememberServerApi() ?: return
    LinkButtonContent(api, onOpenServerSettings, modifier)
}

@Composable
internal fun LinkButtonContent(api: ServerModeApi, onOpenServerSettings: () -> Unit, modifier: Modifier = Modifier) {
    val state by api.state.collectAsStateWithLifecycle()
    val view = linkViewFor(state)
    var open by rememberSaveable { mutableStateOf(false) }
    val who = state.connection?.let { "${state.connection?.personName ?: "You"}. ${view.words}" } ?: view.words
    IconButton(onClick = { open = true }, modifier = modifier.size(48.dp).testTag(LinkTags.BUTTON).semantics { contentDescription = "Account and server status: $who" }) {
        Picture(state.connection, view.tone, 32.dp)
    }
    if (open) LinkSheet(api, onDismiss = { open = false }, onOpenServerSettings = { open = false; onOpenServerSettings() })
}

/** The status pill under a tab's title while something is not normal; nothing otherwise (and without a server link). */
@Composable
fun LinkStatus(onOpenServerSettings: () -> Unit) {
    val api = rememberServerApi() ?: return
    LinkStatusContent(api, onOpenServerSettings)
}

@Composable
internal fun LinkStatusContent(api: ServerModeApi, onOpenServerSettings: () -> Unit) {
    val state by api.state.collectAsStateWithLifecycle()
    val view = linkViewFor(state)
    var open by rememberSaveable { mutableStateOf(false) }
    StatusPill(view, toneColor(view.tone)) { open = true }
    if (open) LinkSheet(api, onDismiss = { open = false }, onOpenServerSettings = { open = false; onOpenServerSettings() })
}

@Composable
private fun toneColor(tone: LinkTone): Color = when (tone) {
    LinkTone.Success -> Studio.colors.success
    LinkTone.Accent -> MaterialTheme.colorScheme.primary
    LinkTone.Warning -> Studio.colors.warning
    LinkTone.Error -> MaterialTheme.colorScheme.error
    LinkTone.None -> Color.Transparent
}

/** The person's photo, else an initial in a circle (a phone when not connected), with the status dot at its bottom-right. */
@Composable
private fun Picture(conn: ServerConnectionInfo?, tone: LinkTone, size: Dp) {
    val scheme = MaterialTheme.colorScheme
    val photo by produceState<ImageBitmap?>(null, conn?.photo, conn?.photoVersion) {
        value = conn?.photo?.let { path -> withContext(Dispatchers.IO) { runCatching { BitmapFactory.decodeFile(path)?.asImageBitmap() }.getOrNull() } }
    }
    Box(Modifier.size(size)) {
        Box(Modifier.size(size).clip(CircleShape).background(scheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) {
            val image = photo
            if (conn != null && image != null) Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(size))
            else if (conn != null) Text(linkInitial(conn.personName), color = scheme.onPrimaryContainer, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.45f).sp)
            else Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(size * 0.6f))
        }
        if (tone != LinkTone.None) {
            val dot = size * 0.34f
            Box(
                Modifier.align(Alignment.BottomEnd).size(dot).background(toneColor(tone), CircleShape).border(2.dp, scheme.background, CircleShape).testTag(LinkTags.DOT),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LinkSheet(api: ServerModeApi, onDismiss: () -> Unit, onOpenServerSettings: () -> Unit) {
    val state by api.state.collectAsStateWithLifecycle()
    val view = linkViewFor(state)
    val conn = state.connection
    val scope = rememberCoroutineScope()
    var asking by remember { mutableStateOf("") }
    val now = remember(state.status.lastSyncAt, state.status.state) { System.currentTimeMillis() }
    StudioSheet(onDismissRequest = onDismiss, modifier = Modifier.testTag(LinkTags.SHEET)) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Picture(conn, view.tone, 72.dp)
            Text(if (conn != null) conn.personName ?: "You" else "This phone", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 8.dp))
            if (conn == null) {
                Text(view.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag(LinkTags.STATE))
                Actions {
                    Button(onClick = { ConnectRequest.ask("new"); onOpenServerSettings() }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.CONNECT)) { Text("Connect to a server") }
                    SettingsLink(onOpenServerSettings)
                }
                return@Column
            }
            Text("Signed in to ${addressHost(state.status.address ?: conn.urls.first())}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                Box(Modifier.size(10.dp).background(toneColor(view.tone), CircleShape))
                Text(view.detail, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag(LinkTags.STATE))
            }
            Text(
                "Synced ${lastSynced(state, now)}".replace("Synced Not yet", "Not synced yet"), style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag(LinkTags.SYNCED),
            )
            Actions {
                when {
                    state.paused -> Button(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.resume() } } }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.RESUME)) { Text("Start using the server again") }
                    state.status.state == ServerLinkState.SignedOut -> Button(onClick = { ConnectRequest.ask("again"); onOpenServerSettings() }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.SIGN_IN)) { Text("Sign in again") }
                    state.status.state == ServerLinkState.Removed -> Button(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.leave() } } }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.FORGET)) { Text("Forget the server") }
                    else -> OutlinedButton(
                        onClick = { scope.launch(Dispatchers.IO) { runCatching { api.syncNow() } } }, enabled = state.status.state != ServerLinkState.Syncing,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.SYNC_NOW),
                    ) { Text("Sync now") }
                }
                SettingsLink(onOpenServerSettings)
                val menu = LinkWords.menu(if (state.paused) "paused" else if (state.status.state == ServerLinkState.Removed) "removed" else "connected")
                menu.pause?.let { TextButton(onClick = { asking = "pause" }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.PAUSE)) { Text(it) } }
                menu.leave?.let { TextButton(onClick = { asking = "leave" }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.LEAVE)) { Text(it) } }
            }
        }
    }
    if (asking.isNotEmpty()) PauseLeaveDialog(api, asking) { asking = "" }
}

@Composable
private fun Actions(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
}

@Composable
private fun SettingsLink(onClick: () -> Unit) {
    OutlinedButton(onClick = onClick, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(LinkTags.SETTINGS)) { Text("Server settings") }
}
