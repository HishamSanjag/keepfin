package app.keepfin.ui.server

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.merge.MergeRuntime
import app.keepfin.server.SERVER_DEVICE_ID
import app.keepfin.core.places.LinkWords
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeApi
import app.keepfin.server.ServerModeState
import app.keepfin.server.ServerRuntime
import app.keepfin.ui.components.SettingsGroup
import app.keepfin.ui.components.SupportingText
import app.keepfin.ui.components.SwitchRow
import app.keepfin.ui.devices.CombineCardBlock
import app.keepfin.ui.devices.CombineStepDialog
import app.keepfin.ui.devices.DeviceCombine
import app.keepfin.ui.devices.SeparateDialog
import app.keepfin.ui.devices.ServiceDeviceCombine
import app.keepfin.ui.devices.combineFor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Settings > Server: connect this phone to a Keepfin Server, see how it is going, choose what the phone keeps, stop using it. The wording matches the
// Windows page (packages/ui/settings/serverLink), with "this phone" for "this PC". [ServerPageContent] is pure over a [ServerModeApi], so tests
// drive it with a fake; [ServerPage] gives it the running one.

/** Tests provide a server here; the app uses [ServerRuntime.api]. */
val LocalServerApi = compositionLocalOf<ServerModeApi?> { null }

/** The combine seam for the server page (tests provide a fake); the app builds it from the merge service. */
val LocalServerCombine = compositionLocalOf<DeviceCombine?> { null }

@Composable
fun rememberServerApi(): ServerModeApi? = LocalServerApi.current ?: remember { ServerRuntime.api() }

object ServerTags {
    const val PAGE = "server-page"
    const val INTRO = "server-intro"
    const val ADDRESS = "server-field-address"
    const val PERSON = "server-field-person"
    const val PASSWORD = "server-field-password"
    const val DEVICE = "server-field-device"
    const val CONNECT = "server-connect"
    const val OPEN_CONNECT = "server-open-connect"
    const val SIGN_IN_AGAIN = "server-sign-in-again"
    const val PAUSED = "server-paused"
    const val RESUME = "server-resume"
    const val PAUSE = "server-pause"
    const val LEAVE = "server-leave"
    const val CONNECT_CLOSE = "server-connect-close"
    const val CONTINUE = "server-continue"
    const val BACK = "server-back"
    const val LOOK_AGAIN = "server-look-again"
    const val ERROR = "server-error"
    const val JOINING = "server-joining"
    const val FACTS = "server-facts"
    const val STATE_LINE = "server-state-line"
    const val SYNC_NOW = "server-sync-now"
    const val ADDRESSES = "server-addresses"
    const val ADD_ADDRESS_FIELD = "server-add-address-field"
    const val ADD_ADDRESS = "server-add-address"
    const val ADDRESS_ERROR = "server-address-error"
    const val DOWNLOAD_HERE = "server-download-here"
    const val COMBINE_INTRO = "server-combine-intro"
    const val COMBINE_REVIEW = "server-combine-review"
    const val REMOVED = "server-removed"
    const val FORGET = "server-forget"
    const val NOT_ON_SERVER = "server-not-on-server"
    fun removeAddress(url: String) = "server-remove-address-$url"
}

/** Settings > Server for the running app. */
@Composable
fun ServerPage(names: KeepNames) {
    val api = rememberServerApi()
    if (api == null) {
        SettingsGroup("", tag = ServerTags.PAGE) { SupportingText("Connecting to a Keepfin Server is not available here.") }
        return
    }
    val combine = LocalServerCombine.current ?: rememberProductionCombine(api) ?: return
    ServerPageContent(api, combine, deviceName = remember { Build.MODEL ?: "Android" }, names = names)
}

@Composable
private fun rememberProductionCombine(api: ServerModeApi): DeviceCombine? {
    val app = androidx.compose.ui.platform.LocalContext.current.applicationContext as android.app.Application
    return remember(api) { runCatching { ServerDeviceCombine(api, ServiceDeviceCombine(MergeRuntime.service(app))) }.getOrNull() }
}

private const val INTRO_TEXT = "Use a Keepfin Server as the main home of your library. This phone keeps a full copy of the list and keeps working when the server is off."

@Composable
fun ServerPageContent(api: ServerModeApi, combine: DeviceCombine, deviceName: String, names: KeepNames) {
    val state by api.state.collectAsStateWithLifecycle()
    var joining by rememberSaveable { mutableStateOf(false) }
    // the Connect screen: "" closed, "new" from the first step, "again" at the sign-in step after the server signed this phone out
    var screen by rememberSaveable { mutableStateOf("") }
    var againUrl by rememberSaveable { mutableStateOf("") }
    var againPerson by rememberSaveable { mutableStateOf("") }
    LaunchedEffect(Unit) {
        ConnectRequest.take()?.let { want ->
            if (want == "again") { againUrl = state.connection?.urls?.firstOrNull().orEmpty(); againPerson = state.connection?.personName.orEmpty() }
            screen = want
        }
    }
    LaunchedEffect(state.needsCombine, state.connection) { if (joining && !state.needsCombine) joining = false }
    val conn = state.connection
    // the Connect screen shows the joining and combine steps itself; the page keeps quiet behind it
    Column(Modifier.fillMaxWidth().testTag(ServerTags.PAGE)) {
        if (screen.isEmpty()) when {
            conn != null && state.status.state == ServerLinkState.Removed -> RemovedGroup(api)
            conn != null && state.paused -> PausedGroup(api)
            conn != null && state.status.state == ServerLinkState.SignedOut -> {
                SettingsGroup("Sign in again") {
                    SupportingText("This phone was signed out of ${conn.urls.first()}. Sign in again to keep your library in step.")
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                        PrimaryButton("Sign in again", ServerTags.SIGN_IN_AGAIN) { againUrl = conn.urls.first(); againPerson = conn.personName.orEmpty(); screen = "again" }
                    }
                }
            }
            conn != null && joining -> JoiningGroup(state, combine)
            conn != null && state.needsCombine -> CombineGroup(combine)
            conn != null -> ConnectedGroups(api, state, combine, names)
            else -> SettingsGroup("Connect to a server") {
                SupportingText(INTRO_TEXT, Modifier.testTag(ServerTags.INTRO))
                Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) { PrimaryButton("Connect to a server", ServerTags.OPEN_CONNECT) { screen = "new" } }
            }
        }
    }
    if (screen.isNotEmpty()) {
        val start = if (screen == "again") ConnectStart(againUrl, againPerson, again = true) else ConnectStart()
        ConnectScreen(api, combine, deviceName, start, joining, { joining = it }, onClose = { screen = "" })
    }
}

@Composable
internal fun Field(label: String, value: String, onChange: (String) -> Unit, tag: String, keyboard: KeyboardType, hint: String? = null, secret: Boolean = false, help: String? = null, onGo: (() -> Unit)? = null) {
    OutlinedTextField(
        value = value, onValueChange = onChange, label = { Text(label) }, singleLine = true,
        placeholder = hint?.let { { Text(it) } }, supportingText = help?.let { { Text(it) } },
        visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        // the keyboard's Go key does what the step's button does
        keyboardOptions = KeyboardOptions(keyboardType = keyboard, imeAction = if (onGo != null) androidx.compose.ui.text.input.ImeAction.Go else androidx.compose.ui.text.input.ImeAction.Default),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onGo = { onGo?.invoke() }),
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).testTag(tag),
    )
}
// ---- other states -----------------------------------------------------------------------------------------------------------

@Composable
private fun RemovedGroup(api: ServerModeApi) {
    val scope = rememberCoroutineScope()
    SettingsGroup("Removed from the server", tag = ServerTags.REMOVED) {
        SupportingText("This phone was removed from the server. Its library is now this phone’s own; nothing was deleted.")
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            Button(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.leave() } } }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.FORGET)) { Text("Forget the server") }
        }
    }
}

@Composable
private fun PausedGroup(api: ServerModeApi) {
    val scope = rememberCoroutineScope()
    var leaving by remember { mutableStateOf(false) }
    SettingsGroup("Paused", tag = ServerTags.PAUSED) {
        SupportingText("Paused. This phone works on its own until you start using the server again. Your sign-in and library are kept.")
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.resume() } } }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.RESUME)) { Text("Start using the server again") }
            TextButton(onClick = { leaving = true }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.LEAVE)) { Text(LinkWords.menu("paused").leave.orEmpty()) }
        }
    }
    if (leaving) PauseLeaveDialog(api, "leave") { leaving = false }
}

@Composable
private fun JoiningGroup(state: ServerModeState, combine: DeviceCombine) {
    val merge by combine.state.collectAsStateWithLifecycle()
    SettingsGroup("Connecting to the server") {
        Row(Modifier.fillMaxWidth().padding(16.dp).testTag(ServerTags.JOINING), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            Text("Bringing your library from the server…", style = MaterialTheme.typography.bodyMedium)
        }
        combineFor(merge, SERVER_DEVICE_ID)?.let { CombineCardBlock(SERVER_DEVICE_ID, SERVER, it, expanded = false, combine = combine, onSeparate = {}, onReview = {}, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
    }
}

/** This phone has a library and the server has another: the same review and Combine as for a paired device. */
@Composable
private fun CombineGroup(combine: DeviceCombine) {
    SettingsGroup("Combine with the server") {
        SupportingText(
            "This phone already has a library, and the server has its own. Review how they would combine; nothing changes until you press Combine.",
            Modifier.testTag(ServerTags.COMBINE_INTRO),
        )
        Column(Modifier.padding(horizontal = 16.dp)) { CombineContent(combine) }
    }
}

/** The combine card, the review button and their dialogs: on the Settings page and in the Connect screen. */
@Composable
internal fun CombineContent(combine: DeviceCombine) {
    val merge by combine.state.collectAsStateWithLifecycle()
    var step by rememberSaveable { mutableStateOf(false) }
    var separate by rememberSaveable { mutableStateOf(false) }
    val mine = combineFor(merge, SERVER_DEVICE_ID)
    Column {
        if (mine != null) CombineCardBlock(SERVER_DEVICE_ID, SERVER, mine, expanded = true, combine = combine, onSeparate = { separate = true }, onReview = { step = true }, modifier = Modifier.padding(vertical = 8.dp))
        Row(Modifier.padding(vertical = 8.dp)) {
            Button(onClick = { step = true }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.COMBINE_REVIEW)) { Text("Review and combine") }
        }
    }
    if (step) CombineStepDialog(SERVER_DEVICE_ID, SERVER, otherIsPc = true, combine = combine, followAt = "this page", onClose = { step = false })
    if (separate) SeparateDialog(SERVER, combine) { separate = false }
}
private const val SERVER = "the server"

// ---- connected --------------------------------------------------------------------------------------------------------------

@Composable
private fun ConnectedGroups(api: ServerModeApi, state: ServerModeState, combine: DeviceCombine, names: KeepNames) {
    val conn = state.connection!!
    val scope = rememberCoroutineScope()
    val merge by combine.state.collectAsStateWithLifecycle()
    var asking by remember { mutableStateOf("") }
    val syncing = state.status.state == ServerLinkState.Syncing
    val now = remember(state.status.lastSyncAt, state.status.state) { System.currentTimeMillis() }

    SettingsGroup("Your server") {
        SupportingText("This phone keeps a full copy of your library list and keeps working when the server is off.")
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).testTag(ServerTags.FACTS), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Fact("Server address", state.status.address ?: conn.urls.first())
            Fact("Signed in as", conn.personName ?: "You")
            Fact("Last synced", lastSynced(state, now))
            Fact("Status", stateLine(state), ServerTags.STATE_LINE)
        }
        state.status.note?.let { SupportingText(it) }
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.syncNow() } } }, enabled = !syncing, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.SYNC_NOW)) { Text("Sync now") }
            TextButton(onClick = { asking = "pause" }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.PAUSE)) { Text(LinkWords.menu("connected").pause.orEmpty()) }
            TextButton(onClick = { asking = "leave" }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.LEAVE)) { Text(LinkWords.menu("connected").leave.orEmpty()) }
        }
    }
    combineFor(merge, SERVER_DEVICE_ID)?.takeIf { it.started || it.done > 0 }?.let { CombineCardBlock(SERVER_DEVICE_ID, SERVER, it, expanded = false, combine = combine, onSeparate = {}, onReview = {}, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) }
    AddressesGroup(api, conn.urls)
    ServerKeepGroup(api, state, names)
    SettingsGroup("Downloads") {
        SwitchRow(
            "Download on this phone even when the server is reachable", state.downloadHere, { on -> scope.launch(Dispatchers.IO) { runCatching { api.setDownloadHere(on) } } },
            subtitle = "Off: downloads run on the server and come here. On: this phone downloads itself.", tag = ServerTags.DOWNLOAD_HERE,
        )
    }
    if (state.notOnServer.isNotEmpty()) NotOnServerGroup(state, names)
    if (asking.isNotEmpty()) PauseLeaveDialog(api, asking) { asking = "" }
}

@Composable
private fun Fact(label: String, value: String, tag: String? = null) {
    Column(Modifier.fillMaxWidth().then(if (tag != null) Modifier.testTag(tag) else Modifier)) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun AddressesGroup(api: ServerModeApi, urls: List<String>) {
    val scope = rememberCoroutineScope()
    var text by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf("") }
    SettingsGroup("Addresses") {
        SupportingText("The same server may answer at its home address and at a Tailscale address. Keepfin uses whichever answers first.")
        Column(Modifier.testTag(ServerTags.ADDRESSES)) {
            for (url in urls) {
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(url, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    if (urls.size > 1) TextButton(onClick = { scope.launch(Dispatchers.IO) { runCatching { api.removeAddress(url) } } }, modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.removeAddress(url))) { Text("Remove") }
                }
            }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = text, onValueChange = { text = it; error = "" }, label = { Text("Another address") }, singleLine = true,
                placeholder = { Text("https://myserver.tail1234.ts.net") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).testTag(ServerTags.ADD_ADDRESS_FIELD),
            )
            if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag(ServerTags.ADDRESS_ERROR))
            OutlinedButton(
                onClick = {
                    when (val checked = checkAddress(text)) {
                        is AddressCheck.Bad -> error = checked.words
                        is AddressCheck.Ok -> scope.launch {
                            val added = withContext(Dispatchers.IO) { runCatching { api.addAddress(checked.url) } }
                            added.onSuccess { ok -> if (ok) text = "" else error = "That address does not look right." }.onFailure { error = connectErrorWords(it) }
                        }
                    }
                },
                enabled = text.isNotBlank(), modifier = Modifier.heightIn(min = 48.dp).testTag(ServerTags.ADD_ADDRESS),
            ) { Text("Add address") }
        }
    }
}

@Composable
private fun NotOnServerGroup(state: ServerModeState, names: KeepNames) {
    val count = state.notOnServer.size
    SettingsGroup("$count ${if (count == 1) "item is" else "items are"} only on this phone", tag = ServerTags.NOT_ON_SERVER) {
        for (entry in state.notOnServer) {
            val name by androidx.compose.runtime.produceState<String?>(null, entry.itemId) { value = withContext(Dispatchers.IO) { runCatching { names.nameOf(KeepKind.Item, entry.itemId) }.getOrNull() } }
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Text(name ?: "An item", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                Text(entry.message, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
