package app.keepfin.ui.server

import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.core.places.LinkWords
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

// What the account button of the top bar says: pure, so it is unit-tested. The words are decided in the shared core (places/LinkWords), the same as on Windows.

enum class LinkTone { None, Success, Accent, Warning, Error }

/** [words] is the short state, [detail] the full line in the sheet; [tone] colours the dot; [pill] the status pill's words, null when all is well. */
data class LinkView(val words: String, val detail: String, val tone: LinkTone, val kind: String = "none", val pill: String? = null)

/** True for a Tailscale address: a `.ts.net` name or an address in 100.64.0.0/10 (decided in the shared core). */
fun isTailscaleAddress(address: String): Boolean = LinkWords.route(address) == "tailscale"

private fun toneOf(tone: String) = when (tone) {
    "success" -> LinkTone.Success
    "busy" -> LinkTone.Accent
    "warning" -> LinkTone.Warning
    "danger" -> LinkTone.Error
    else -> LinkTone.None
}

fun linkViewFor(state: ServerModeState): LinkView {
    val conn = state.connection
    val kind = if (conn == null) "none" else if (state.paused) "paused" else when (state.status.state) {
        ServerLinkState.Syncing -> "syncing"
        ServerLinkState.Offline -> "offline"
        ServerLinkState.SignedOut -> "signedOut"
        ServerLinkState.Removed -> "removed"
        else -> "connected"
    }
    val route = LinkWords.route(state.status.address ?: conn?.urls?.firstOrNull().orEmpty())
    val view = LinkWords.view(kind, route, "this phone")
    return LinkView(view.label, view.detail, toneOf(view.tone), kind, LinkWords.pill(kind, "this phone", roomy = false))
}
/** The Connect screen asked for from outside Settings (the status button): the server page opens it at once, once. */
object ConnectRequest {
    @Volatile private var wanted: String? = null
    fun ask(screen: String) { wanted = screen }
    fun take(): String? = wanted.also { wanted = null }
}

/** The letter in the circle: the first of the person's name. */
fun linkInitial(name: String?): String = name?.trim()?.firstOrNull()?.uppercaseChar()?.toString() ?: "Y"

/** "192.168.1.20:8080": the address without its scheme. */
fun addressHost(address: String): String =
    address.toHttpUrlOrNull()?.let { if (it.port == (if (it.isHttps) 443 else 80)) it.host else "${it.host}:${it.port}" } ?: address
