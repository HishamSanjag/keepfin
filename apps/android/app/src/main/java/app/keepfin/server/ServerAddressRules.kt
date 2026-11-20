package app.keepfin.server

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

// Decision S12 (dev-docs/plans/SERVER-MODE-SPEC.md): a server on the home network or a tailnet is usually plain http. The token and the
// password cross plain http only to private or Tailscale addresses; every other address needs https.

const val HTTPS_NEEDED = "This address needs https. Use https://, a home-network address, or a Tailscale address."

private fun ipv4(host: String): List<Int>? {
    val parts = host.split('.')
    if (parts.size != 4) return null
    val nums = parts.map { p -> if (p.isEmpty() || p.length > 3 || p.any { it !in '0'..'9' }) return null else p.toInt() }
    return if (nums.all { it in 0..255 }) nums else null
}

/** True for a host that is on this phone's own network or a tailnet: plain http to it is allowed. */
fun isPrivateOrTailscaleHost(rawHost: String): Boolean {
    val host = rawHost.trim().removePrefix("[").removeSuffix("]").trimEnd('.').lowercase()
    if (host.isEmpty()) return false
    if (host == "::1" || host == "localhost") return true
    if (host.endsWith(".local") || host.endsWith(".ts.net")) return true
    val ip = ipv4(host) ?: return false
    val (a, b) = ip[0] to ip[1]
    return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254) || (a == 100 && b in 64..127)
}

/** True when a token may be sent to [url]: any https address, or an http address that is private or Tailscale. */
fun serverAddressAllowed(url: String): Boolean {
    val parsed = url.toHttpUrlOrNull() ?: return false
    return parsed.isHttps || isPrivateOrTailscaleHost(parsed.host)
}
