package app.keepfin.ui.server

import app.keepfin.net.PeerHttpError
import app.keepfin.net.PlaySource
import app.keepfin.server.HTTPS_NEEDED
import app.keepfin.server.KeepRules
import app.keepfin.server.ServerAccountError
import app.keepfin.server.ServerLinkState
import app.keepfin.server.ServerModeState
import app.keepfin.server.normalizeServerUrl
import app.keepfin.server.serverAddressAllowed
import java.util.Locale

// The words of the Server screens and the status chip: pure, so they are unit-tested. They match the Windows app (packages/ui/settings/serverLink),
// with "this phone" where it says "this PC".

private const val GB = 1024L * 1024 * 1024
private const val MB = 1024L * 1024

sealed interface AddressCheck {
    data class Ok(val url: String) : AddressCheck
    data class Bad(val words: String) : AddressCheck
}

/** "192.168.1.10:8420" is taken as http://192.168.1.10:8420. A plain-http address that is not private or Tailscale is explained. */
fun checkAddress(text: String): AddressCheck {
    if (text.isBlank()) return AddressCheck.Bad("Enter the address of your Keepfin Server.")
    val url = normalizeServerUrl(text) ?: return AddressCheck.Bad("That address does not look right. It is something like http://192.168.1.10:8420.")
    if (!serverAddressAllowed(url)) return AddressCheck.Bad(HTTPS_NEEDED)
    return AddressCheck.Ok(url)
}

enum class ChipTone { Warning, Busy, Danger }

class ChipView(val label: String, val tone: ChipTone)

/** The status chip: only while a connection exists and something needs saying. Quiet when connected and idle. */
fun chipFor(state: ServerModeState): ChipView? {
    if (state.connection == null) return null
    return when (state.status.state) {
        ServerLinkState.Offline -> ChipView("Server offline · working on this phone", ChipTone.Warning)
        ServerLinkState.Syncing -> ChipView("Syncing…", ChipTone.Busy)
        ServerLinkState.Removed -> ChipView("Removed from the server", ChipTone.Danger)
        ServerLinkState.SignedOut -> ChipView("Sign in to the server again", ChipTone.Danger)
        else -> null
    }
}

private fun files(n: Int) = "$n ${if (n == 1) "file" else "files"}"

/** The state line on the connected page. */
fun stateLine(state: ServerModeState): String {
    val pending = state.status.pending?.takeIf { it > 0 }
    return when (state.status.state) {
        ServerLinkState.Syncing -> if (pending != null) "Syncing… · ${files(pending)} to go" else "Syncing…"
        ServerLinkState.Offline -> "Server offline · working on this phone"
        ServerLinkState.Connected -> if (pending != null) "Connected · ${files(pending)} to go" else "Connected"
        else -> "Waiting for the server…"
    }
}

fun lastSynced(state: ServerModeState, now: Long): String = state.status.lastSyncAt?.let { PlaySource.ago(it, now) } ?: "Not yet"

/** Whole numbers stay whole: 20 GB, but 8.4 GB; small amounts in MB. */
fun sizeText(bytes: Long): String = when {
    bytes >= GB -> String.format(Locale.ROOT, "%.1f", bytes.toDouble() / GB).removeSuffix(".0") + " GB"
    bytes >= MB -> "${bytes / MB} MB"
    bytes > 0 -> "Under 1 MB"
    else -> "0 GB"
}

/** One plain line about what the automatic part is doing. */
fun keepWords(rules: KeepRules): String =
    if (rules.everything) "Every file in your library comes down to this phone."
    else "Your downloads on this phone, favourites, and what you played lately. The oldest make room; your choices above never do."

/** Why a sign-in failed, in words for the person. */
fun connectErrorWords(e: Throwable): String = when (e) {
    is ServerAccountError -> e.message.orEmpty()
    is PeerHttpError -> e.message.orEmpty().ifBlank { "The server did not accept that." }
    is java.io.IOException -> "The server did not answer. Check the address, and that this phone is on the same network or on Tailscale."
    else -> e.message?.takeIf { it.isNotBlank() } ?: "That did not work."
}

/** The words of a server job's state, as under any "Download on…" row. */
fun jobStateWords(state: String): String = when (state) {
    "sending" -> "Waiting for the server"
    "refused" -> "Refused"
    "queued" -> "Waiting its turn"
    "preparing" -> "Getting ready"
    "downloading" -> "Downloading"
    "processing" -> "Finishing"
    "completed" -> "Done"
    "failed" -> "Failed"
    "cancelled" -> "Stopped"
    "paused" -> "Paused"
    else -> state
}
