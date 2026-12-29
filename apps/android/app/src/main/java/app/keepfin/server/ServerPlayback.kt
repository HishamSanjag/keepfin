package app.keepfin.server

import app.keepfin.net.NetService
import app.keepfin.net.PeerHttp
import app.keepfin.net.PlayChoice
import java.io.IOException

// Playing a file this phone does not hold from the Keepfin Server: the player reads `/v1/revisions/<sha256>` with real Range requests (so
// seeking works) and the device's token, in the foreground and in background playback alike. Nothing is saved on this phone. Offline, the
// item is marked as not playable. The player address is the same `keepfin-peer://content/<hex>` an item that is not here already has.

/** Reads one revision of the server with Range requests. */
internal class ServerStreamer(private val client: PeerHttp) {
    /** The file's size from the server, or null when it does not hold the file. */
    fun source(hex: String, name: String, item: String? = null): NetService.PeerSource? {
        val path = "/v1/revisions/$hex" + (item?.let { "?item=${java.net.URLEncoder.encode(it, "UTF-8")}" } ?: "")
        val size = try {
            client.request("HEAD", path, timeoutMs = 10_000).use { if (it.code == 200) it.header("content-length")?.toLongOrNull() else null }
        } catch (e: IOException) {
            null
        } catch (e: ServerSignedOut) {
            null // the link has ended by now; a paired device may still play it
        } catch (e: ServerRemoved) {
            null
        } ?: return null
        return NetService.PeerSource(size, name) { range -> open(path, range) }
    }

    private fun open(path: String, range: LongRange?): NetService.PeerStream {
        val headers = if (range != null) mapOf("range" to "bytes=${range.first}-${range.last}") else emptyMap()
        val response = client.request("GET", path, headers = headers, timeoutMs = 60_000)
        return NetService.PeerStream(response.code, response.body?.contentLength() ?: -1, response.header("content-range"), response.body!!.byteStream()) { response.close() }
    }
}

object ServerPlayback {
    /** What the player and the screens call the server. */
    const val NAME = "the server"

    @Volatile internal var streamer: (() -> ServerStreamer?)? = null
    @Volatile internal var connected: () -> Boolean = { false }
    @Volatile internal var configured: () -> Boolean = { false }
    @Volatile internal var lastSeen: () -> Long? = { null }

    /** A source for a file of the library that is not on this phone; null when the server is not reachable now or does not hold it. */
    fun source(hex: String, name: String, item: String? = null): NetService.PeerSource? = streamer?.invoke()?.source(hex, name, item)

    /**
     * Where an item that is not on this phone plays from, given what paired devices offer: the server when it is reachable, else a paired
     * device that can, else "not reachable" when a server is connected, else what the devices said.
     */
    fun choose(peers: PlayChoice): PlayChoice = when {
        connected() -> PlayChoice.Peer(NAME)
        peers is PlayChoice.Peer -> peers
        configured() -> PlayChoice.Unreachable(NAME, lastSeen())
        else -> peers
    }
}
