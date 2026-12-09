package app.keepfin.server

import app.keepfin.net.SCAN_CONCURRENCY
import app.keepfin.net.SCAN_CONNECT_MS
import app.keepfin.net.Nic
import app.keepfin.net.scanTargets
import app.keepfin.net.systemNics
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentLinkedQueue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

// Finding a Keepfin Server without typing its address (the same search as packages/engine/server/serverFind.ts): every host of the /24 around
// the phone's Wi-Fi address gets a TCP connect on the server port, and only hosts with it open are asked for the sign-in-free /api/v1/hello.
// Only product "Keepfin Server" counts. The phone cannot list its Tailscale peers (no local status API), so only the home network is searched.

const val SERVER_PORT = 8420
private const val HELLO_MS = 1500
private const val TOTAL_MS = 8000L

/** A server that answered the search. [tailscale] is false here: only the home network is searched. */
data class FoundServer(val url: String, val version: String, val setup: Boolean, val tailscale: Boolean = false)

/** The two network steps of a search, replaced by a fake in tests. Both block. */
interface FindLayer {
    fun portOpen(host: String, port: Int, timeoutMs: Int): Boolean

    /** What `/api/v1/hello` says, or null when the host is not a Keepfin Server or too slow. */
    fun hello(host: String, port: Int, timeoutMs: Int): FoundHello?
}

class FoundHello(val version: String, val setup: Boolean)

fun parseHello(o: JSONObject?): FoundHello? =
    if (o == null || o.optString("product") != "Keepfin Server") null else FoundHello(o.optString("version").take(40), o.optBoolean("setup"))

class ServerFind(
    private val addresses: () -> List<String>,
    private val layer: FindLayer,
    private val port: Int = SERVER_PORT,
    private val concurrency: Int = SCAN_CONCURRENCY,
    private val connectMs: Int = SCAN_CONNECT_MS,
    private val helloMs: Int = HELLO_MS,
    private val totalMs: Long = TOTAL_MS,
) {
    /** Blocks (network): call off the main thread. */
    fun search(): List<FoundServer> = runBlocking { searchNow() }

    private suspend fun searchNow(): List<FoundServer> = withContext(Dispatchers.IO) {
        val hosts = scanTargets(addresses())
        val gate = Semaphore(concurrency)
        val found = ConcurrentLinkedQueue<Pair<Int, FoundServer>>()
        withTimeoutOrNull(totalMs) {
            coroutineScope {
                hosts.mapIndexed { index, host ->
                    async {
                        gate.withPermit {
                            val open = try { layer.portOpen(host, port, connectMs) } catch (e: Exception) { false }
                            if (!open) return@withPermit
                            val hello = try { layer.hello(host, port, helloMs) } catch (e: Exception) { null } ?: return@withPermit
                            found += index to FoundServer("http://$host:$port", hello.version, hello.setup)
                        }
                    }
                }.awaitAll()
            }
        }
        found.sortedBy { it.first }.map { it.second }.distinctBy { it.url }
    }
}

/** The phone's own Wi-Fi or Ethernet addresses. */
fun localAddresses(nics: List<Nic> = systemNics()): List<String> = nics.filter { it.up && !it.loopback }.flatMap { it.addresses }

object SocketFindLayer : FindLayer {
    override fun portOpen(host: String, port: Int, timeoutMs: Int): Boolean = try {
        Socket().use { it.connect(InetSocketAddress(host, port), timeoutMs); true }
    } catch (e: Exception) {
        false
    }

    override fun hello(host: String, port: Int, timeoutMs: Int): FoundHello? {
        val c = URL("http://$host:$port/api/v1/hello").openConnection() as HttpURLConnection
        return try {
            c.connectTimeout = timeoutMs
            c.readTimeout = timeoutMs
            c.setRequestProperty("Accept", "application/json")
            if (c.responseCode != 200) null else parseHello(JSONObject(c.inputStream.use { it.readNBytes(4096).toString(Charsets.UTF_8) }))
        } catch (e: Exception) {
            null
        } finally {
            c.disconnect()
        }
    }
}
