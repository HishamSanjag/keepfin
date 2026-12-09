package app.keepfin.ui.server

import app.keepfin.server.FoundServer


/** The words of one found server, as on Windows: "Keepfin Server 1.2.3 · home network · not set up yet". */
fun foundServerLine(server: FoundServer): String =
    "Keepfin Server ${server.version} · ${if (server.tailscale) "Tailscale" else "home network"}" + if (server.setup) " · not set up yet" else ""

const val NO_SERVER_ANSWERED = "No server answered. Check that it is running, or type its address below."
