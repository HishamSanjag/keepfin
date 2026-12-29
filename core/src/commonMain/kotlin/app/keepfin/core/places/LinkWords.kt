package app.keepfin.core.places

import app.keepfin.core.groupDigits
import app.keepfin.core.providers.Url

// The words of the status button (picture and dot at the top right, menu below) and of the dialogs for pausing, leaving and being
// removed (plan sections 8 and 9). One decision for both apps; [device] is "this PC" or "this phone".

/** [state]: connected, syncing, offline, signedOut, removed, paused or none. [route]: home, tailscale, pc or web (see [LinkWords.route]). */
class LinkView(val kind: String, val label: String, val detail: String, val tone: String)

/** The menu entries that exist in a state: Pause and Leave when connected-ish, Forget only once removed. */
class LinkMenu(val pause: String?, val leave: String?, val forget: String?)

class Dialog(val message: String, val primary: String, val secondary: String?, val cancel: String?)

object LinkWords {
    /** How an address reaches the server: this PC, Tailscale (a .ts.net name or 100.64.0.0/10), a home-network address, or another web address. */
    fun route(address: String): String {
        val raw = address.trim()
        val parsed = Url.parse(raw)?.takeIf { it.host != null }
        var host = (parsed?.hostname ?: raw).lowercase()
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length - 1)
        while (host.endsWith(".")) host = host.substring(0, host.length - 1)
        if (host == "localhost" || host == "::1" || host.startsWith("127.")) return "pc"
        if (host.endsWith(".ts.net")) return "tailscale"
        val octets = ipv4(host)
        if (octets != null) {
            val a = octets[0]
            val b = octets[1]
            if (a == 100 && b in 64..127) return "tailscale"
            if (a == 10 || (a == 192 && b == 168) || (a == 172 && b in 16..31) || (a == 169 && b == 254)) return "home"
            return "web"
        }
        if (host.startsWith("fd7a:115c:a1e0:")) return "tailscale"
        return if (host.isNotEmpty() && host.all { it in 'a'..'z' || it in '0'..'9' || it == '-' } || host.endsWith(".local")) "home" else "web"
    }

    private fun ipv4(host: String): List<Int>? {
        val parts = host.split('.')
        if (parts.size != 4) return null
        val out = ArrayList<Int>(4)
        for (p in parts) {
            if (p.isEmpty() || p.length > 3 || p.any { it !in '0'..'9' }) return null
            out.add(p.toInt())
        }
        return out
    }

    private fun connected(route: String, here: String): Pair<String, String> = when (route) {
        "tailscale" -> "Home server · Tailscale" to "Connected through Tailscale"
        "home" -> "Home server" to "Connected through your home network"
        "pc" -> "Home server · $here" to "Connected to the server on $here"
        else -> "Home server" to "Connected to the server"
    }

    /** [state] none (no server) reads as the device itself. The tone is success, busy, warning, danger or muted. */
    fun view(state: String, route: String, device: String): LinkView = when (state) {
        // the server on this computer: a Mac says so, the others keep the words they had
        "connected" -> connected(route, if (device == "this Mac") device else "this PC").let { LinkView(state, it.first, it.second, "success") }
        "syncing" -> LinkView(state, "Syncing…", "Syncing…", "busy")
        "offline" -> LinkView(state, "Server off · working on $device", "Server off · $device keeps working and catches up later", "warning")
        "signedOut" -> LinkView(state, "Sign in again", "The server signed $device out. Sign in again to carry on.", "warning")
        "removed" -> LinkView(state, "Removed from the server", "You were removed from the server", "danger")
        "paused" -> LinkView(state, "Paused", "Paused. " + device.replaceFirstChar { it.uppercaseChar() } + " works on its own until you start using the server again.", "muted")
        else -> LinkView("none", cap(device), "Your library is on $device.", "muted")
    }

    /** How long a sync runs before the status pill says so: a quick pass never shows. */
    const val PILL_SYNC_DELAY_MS = 2_000L

    /**
     * The words of the status pill in the middle of the top bar, or null when all is well (connected, or no server) and nothing shows.
     * [roomy]: a wide Windows bar has room for the whole line; the phone and a narrow window say the first words only.
     */
    fun pill(state: String, device: String, roomy: Boolean): String? = when (state) {
        "offline" -> if (roomy) "Server off · working on $device" else "Server off"
        "syncing" -> "Syncing…"
        "signedOut" -> "Sign in again"
        "removed" -> "Removed from the server"
        "paused" -> "Server paused"
        else -> null
    }

    private fun cap(text: String): String = if (text.isEmpty()) text else text.substring(0, 1).uppercase() + text.substring(1)

    /** Which of Pause using the server / Leave the server / Forget the server the menu offers. */
    fun menu(state: String): LinkMenu = when (state) {
        "removed" -> LinkMenu(null, null, "Forget the server")
        "none" -> LinkMenu(null, null, null)
        "paused" -> LinkMenu(null, "Leave the server", null)
        else -> LinkMenu("Pause using the server", "Leave the server", null)
    }

    private fun items(n: Long): String = groupDigits(n) + (if (n == 1L) " item" else " items")

    /** [onlyOnServer] items (their size is [sizeText], e.g. "3.4 GB") are not on this device. With none, nothing needs asking. */
    fun pauseDialog(onlyOnServer: Long, sizeText: String, device: String): Dialog =
        if (onlyOnServer <= 0L) Dialog("Pause using the server? $device keeps working on its own and carries on where it stopped when you start again.", "Pause", null, "Cancel")
        else Dialog(
            items(onlyOnServer) + " (" + sizeText + ") " + (if (onlyOnServer == 1L) "is" else "are") + " only on your server. Get " + (if (onlyOnServer == 1L) "it" else "them") + " on $device first?",
            "Get " + (if (onlyOnServer == 1L) "it" else "them") + ", then pause", "Pause now", "Cancel",
        )

    fun leaveDialog(held: Long, onlyOnServer: Long, device: String): Dialog = Dialog(
        "${cap(device)} keeps the " + items(held) + " it holds. " +
            (if (onlyOnServer <= 0L) "Nothing is only on your server." else items(onlyOnServer) + " stay only on your server and leave " + device + "'s list."),
        "Leave", null, "Cancel",
    )

    fun removedDialog(device: String): Dialog =
        Dialog("${cap(device)} was removed from the server. Its library is now $device's own; nothing was deleted.", "Forget the server", null, null)
}
