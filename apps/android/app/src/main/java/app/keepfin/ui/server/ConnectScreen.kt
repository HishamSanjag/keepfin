package app.keepfin.ui.server

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.server.FoundServer
import app.keepfin.server.ServerModeApi
import app.keepfin.ui.devices.DeviceCombine
import app.keepfin.ui.theme.Studio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Connecting this phone to a Keepfin Server: one full-screen page over Settings, as on Windows (packages/ui/settings/serverLink/ConnectWindow.tsx).
// Choose the server (found by itself, or typed), sign in to it, then decide what happens to this phone's library.

/** Where the screen starts: with a [url] it opens at the sign-in step ([again]: the server signed this phone out). */
internal data class ConnectStart(val url: String? = null, val person: String = "", val again: Boolean = false)

private enum class Step { Pick, SignIn, Joining, Combine }


@Composable
internal fun ConnectScreen(
    api: ServerModeApi, combine: DeviceCombine, defaultDevice: String, start: ConnectStart,
    joining: Boolean, onJoining: (Boolean) -> Unit, onClose: () -> Unit,
) {
    val state by api.state.collectAsStateWithLifecycle()
    var url by rememberSaveable { mutableStateOf(start.url) }
    val combining = !joining && state.connection != null && state.needsCombine
    val step = if (joining) Step.Joining else if (combining) Step.Combine else if (url != null) Step.SignIn else Step.Pick
    // once the library is brought over or combined, the screen has done its job
    var waited by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(joining, combining, state.connection) {
        if (joining || combining) waited = true else if (waited && state.connection != null) onClose()
    }
    val closable = step != Step.Joining
    Dialog(
        onDismissRequest = { if (closable) onClose() },
        properties = DialogProperties(dismissOnBackPress = closable, dismissOnClickOutside = false, usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Spacer(Modifier.weight(1f))
                    if (closable) IconButton(onClick = onClose, modifier = Modifier.size(48.dp).testTag(ServerTags.CONNECT_CLOSE)) { Icon(Icons.Outlined.Close, contentDescription = "Close") }
                }
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    LinkArt(url?.let(::addressHost), linked = step == Step.Joining || step == Step.Combine)
                    when (step) {
                        Step.Pick -> PickServer(api) { url = it }
                        Step.SignIn -> SignIn(api, url.orEmpty(), start, defaultDevice, onBack = { url = null }, onJoining = onJoining, onClose = onClose)
                        Step.Joining -> Heading("Connected", "Bringing your library from the server…", "This phone takes your library from the server.") {
                            Row(Modifier.testTag(ServerTags.JOINING), verticalAlignment = Alignment.CenterVertically) { CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) }
                        }
                        Step.Combine -> Heading(
                            "Step 3 of 3", "Combine this phone’s library with the server’s",
                            "This phone and your server each have a library. Combine them into one to start using the server. Your files stay where they are and nothing is deleted.",
                        ) { CombineContent(combine) }
                    }
                }
            }
        }
    }
}

@Composable
private fun Heading(eyebrow: String, title: String, hint: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(eyebrow, style = MaterialTheme.typography.labelLarge, color = Studio.colors.accentText)
        Text(title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
        Text(hint, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        content()
    }
}

/** This phone and the server, joined by a line once they are connected. Decorative. */
@Composable
private fun LinkArt(server: String?, linked: Boolean) {
    val box = MaterialTheme.colorScheme.surfaceContainerHigh
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        ArtNode(Icons.Outlined.PhoneAndroid, "This phone", box)
        HorizontalDivider(Modifier.weight(1f).padding(horizontal = 8.dp), thickness = if (linked) 3.dp else 1.dp, color = if (linked) Studio.colors.action else MaterialTheme.colorScheme.outline)
        ArtNode(Icons.Outlined.Dns, server ?: "Keepfin Server", box)
    }
}

@Composable
private fun ArtNode(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, fill: androidx.compose.ui.graphics.Color) {
    Surface(shape = RoundedCornerShape(12.dp), color = fill, modifier = Modifier.width(112.dp)) {
        Column(Modifier.padding(12.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(24.dp))
            Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
    }
}

// ---- step 1 ---------------------------------------------------------------------------------------------------------------------

/** The servers that answered on the networks, or an address typed in. The search starts by itself. */
@Composable
private fun PickServer(api: ServerModeApi, onPick: (String) -> Unit) {
    var found by remember { mutableStateOf<List<FoundServer>?>(null) }
    var looking by remember { mutableStateOf(true) }
    var round by remember { mutableStateOf(0) }
    var address by rememberSaveable { mutableStateOf("") }
    var addressError by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(round) {
        looking = true
        found = withContext(Dispatchers.IO) { runCatching { api.findServers() }.getOrDefault(emptyList()) }
        looking = false
    }
    fun typed() {
        when (val checked = checkAddress(address)) {
            is AddressCheck.Bad -> addressError = checked.words
            is AddressCheck.Ok -> onPick(checked.url)
        }
    }
    Heading("Step 1 of 3", "Connect to your Keepfin Server", "Use it as the main home of your library. This phone keeps a full copy and keeps working when the server is off.") {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (looking) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    Text("Looking on your network…", style = MaterialTheme.typography.bodyMedium)
                }
            } else {
                Text(if (found.isNullOrEmpty()) NO_SERVER_ANSWERED else "Found on your networks:", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            found?.forEach { FoundRow(it, onPick) }
            if (!looking) TextButton(onClick = { round++ }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.LOOK_AGAIN)) { Text("Look again") }
            HorizontalDivider()
            Field("Not listed? Type its address", address, { address = it; addressError = "" }, ServerTags.ADDRESS, keyboard = KeyboardType.Uri, hint = "http://192.168.1.10:8420", help = "https://, a home-network address or a Tailscale address. Keepfin sends your password only to those.", onGo = { if (address.isNotBlank()) typed() })
            if (addressError.isNotEmpty()) Text(addressError, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag(ServerTags.ERROR))
            PrimaryButton("Continue", ServerTags.CONTINUE, enabled = address.isNotBlank(), onClick = ::typed)
        }
    }
}

@Composable
private fun FoundRow(server: FoundServer, onPick: (String) -> Unit) {
    val host = addressHost(server.url)
    val shape = RoundedCornerShape(12.dp)
    // the whole row is the button; a server that is not set up yet has none
    val pick = if (server.setup) Modifier else Modifier.clip(shape).clickable { onPick(server.url) }
    Surface(shape = shape, color = MaterialTheme.colorScheme.surfaceContainerLow, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth().then(pick).testTag("server-found-${server.url}")) {
        Row(
            Modifier.heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(Icons.Outlined.Dns, contentDescription = null, modifier = Modifier.size(20.dp))
            Column(Modifier.weight(1f)) {
                Text(host, fontWeight = FontWeight.Bold)
                Text(foundServerLine(server), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (server.setup) Text("Not set up yet: open ${server.url} in a browser to create the owner first.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!server.setup) Text("Sign in ›", style = MaterialTheme.typography.labelLarge, color = Studio.colors.accentText)
        }
    }
}

// ---- step 2 ---------------------------------------------------------------------------------------------------------------------

/** Sign in to the chosen server as yourself; this phone is listed there by its name. */
@Composable
private fun SignIn(api: ServerModeApi, url: String, start: ConnectStart, defaultDevice: String, onBack: () -> Unit, onJoining: (Boolean) -> Unit, onClose: () -> Unit) {
    val again = start.again
    var name by rememberSaveable { mutableStateOf(start.person) }
    var password by rememberSaveable { mutableStateOf("") }
    var device by rememberSaveable { mutableStateOf(defaultDevice) }
    var renaming by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    fun submit() {
        busy = true
        error = ""
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    // a phone signed out of a server signs in again: the old sign-in is dropped first (the library stays), then the same steps as a first connection
                    if (again) api.disconnect()
                    api.connect(url, name.trim(), password, device.trim().ifEmpty { defaultDevice })
                }
            }
            busy = false
            result.onSuccess { r ->
                password = ""
                // joining and combining go on in this screen; otherwise the phone is connected
                if (!r.joining && !r.needsCombine) onClose() else onJoining(r.joining)
            }.onFailure { error = connectErrorWords(it) }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (again) Text("Signed out", style = MaterialTheme.typography.labelLarge, color = Studio.colors.accentText)
        else TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.BACK)) { Text("‹ Choose another server") }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Outlined.Dns, contentDescription = null, modifier = Modifier.size(20.dp))
            Text(addressHost(url), fontWeight = FontWeight.Bold)
        }
        Text(if (again) "Sign in again" else "Sign in", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
        Text(
            if (again) "The server signed this phone out. Sign in again to keep your library in step." else "With your name and password on this server.",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Field("Your name", name, { name = it }, ServerTags.PERSON, keyboard = KeyboardType.Text)
        Field("Password", password, { password = it }, ServerTags.PASSWORD, keyboard = KeyboardType.Password, secret = true, onGo = { if (!busy && name.isNotBlank() && password.isNotEmpty()) submit() })
        if (renaming) Field("This phone’s name", device, { device = it }, ServerTags.DEVICE, keyboard = KeyboardType.Text, help = "How this phone is listed on the server.")
        else Row(verticalAlignment = Alignment.CenterVertically) {
            Text("This phone shows on the server as $device · ", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = { renaming = true }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Change") }
        }
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.testTag(ServerTags.ERROR))
        PrimaryButton(if (busy) "Signing in…" else "Sign in", ServerTags.CONNECT, enabled = !busy && name.isNotBlank() && password.isNotEmpty(), busy = busy, onClick = ::submit)
    }
}

/** The one strong action of a step, in the action colour. */
@Composable
internal fun PrimaryButton(label: String, tag: String, enabled: Boolean = true, busy: Boolean = false, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled, modifier = Modifier.heightIn(min = 48.dp).testTag(tag),
        colors = ButtonDefaults.buttonColors(containerColor = Studio.colors.action, contentColor = Studio.colors.onAction),
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Studio.colors.onAction)
        Text(if (busy) "  $label" else label)
    }
}
