package app.keepfin.ui.server

import app.keepfin.merge.CombineState
import app.keepfin.server.KeepRules
import app.keepfin.server.ServerModeApi
import app.keepfin.ui.devices.DeviceCombine
import kotlinx.coroutines.flow.StateFlow

// Combine with the server as the other library: the same review and progress screens as for a paired device (ui/devices/CombineScreens.kt),
// with the server's own calls underneath. The progress, pause and separate calls are the merge service's, which the server shares.

/** Reviews, starts and cancels through the server; everything else is [base]. */
class ServerDeviceCombine(private val api: ServerModeApi, private val base: DeviceCombine) : DeviceCombine by base {
    override val state: StateFlow<CombineState> get() = base.state
    override fun review(deviceId: String): String? = try { api.combinePreview().refusal } catch (e: Exception) { e.message ?: "That did not work." }
    override fun start(deviceId: String, keepMine: Boolean): String? = try { api.combineStart(keepMine); null } catch (e: Exception) { e.message ?: "That did not work." }
    override fun cancel(): String? = try { api.combineCancel(); null } catch (e: Exception) { e.message ?: "That did not work." }
}

/** What "Always on this phone" can be set on. */
enum class KeepKind(val label: String) { Space("Space"), Playlist("Playlist"), Item("Item") }

fun KeepRules.has(kind: KeepKind, id: String): Boolean = when (kind) {
    KeepKind.Space -> id in spaces
    KeepKind.Playlist -> id in playlists
    KeepKind.Item -> id in items
}

fun KeepRules.with(kind: KeepKind, id: String, on: Boolean): KeepRules = when (kind) {
    KeepKind.Space -> copy(spaces = if (on) spaces + id else spaces - id)
    KeepKind.Playlist -> copy(playlists = if (on) playlists + id else playlists - id)
    KeepKind.Item -> copy(items = if (on) items + id else items - id)
}

/** The kept things of the rules as (kind, id) pairs, spaces first. */
fun KeepRules.kept(): List<Pair<KeepKind, String>> =
    spaces.sorted().map { KeepKind.Space to it } + playlists.sorted().map { KeepKind.Playlist to it } + items.sorted().map { KeepKind.Item to it }
