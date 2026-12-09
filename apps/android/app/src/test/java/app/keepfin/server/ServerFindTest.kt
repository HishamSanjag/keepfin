package app.keepfin.server

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.json.JSONObject

class ServerFindTest {
    private val wifi = listOf("192.168.1.5")

    /** [answers] maps a host to its hello body; a host with a null body has the port open but is not a server. */
    private fun layer(answers: Map<String, String?>) = object : FindLayer {
        override fun portOpen(host: String, port: Int, timeoutMs: Int) = host in answers
        override fun hello(host: String, port: Int, timeoutMs: Int) = answers[host]?.let { body -> parseHello(runCatching { JSONObject(body) }.getOrNull()) }
    }

    private fun server(version: String = "1.0.0", setup: Boolean = false) = """{"product":"Keepfin Server","version":"$version","api":1,"setup":$setup}"""

    @Test fun findsAServerOnTheHomeNetwork() {
        val found = ServerFind({ wifi }, layer(mapOf("192.168.1.20" to server("1.2.3", true)))).search()
        assertEquals(listOf(FoundServer("http://192.168.1.20:8420", "1.2.3", true)), found)
    }

    @Test fun ignoresAnotherProductAndNonJson() {
        val found = ServerFind({ wifi }, layer(mapOf("192.168.1.7" to """{"product":"Other"}""", "192.168.1.8" to "hello", "192.168.1.9" to null))).search()
        assertTrue(found.isEmpty())
    }

    @Test fun listsEachAddressOnceInOrder() {
        val found = ServerFind({ wifi + "192.168.1.6" }, layer(mapOf("192.168.1.30" to server(), "192.168.1.20" to server()))).search()
        assertEquals(listOf("http://192.168.1.20:8420", "http://192.168.1.30:8420"), found.map { it.url })
    }

    @Test fun skipsThePhonesOwnTailnetAddress() {
        val found = ServerFind({ listOf("100.64.0.5") }, layer(mapOf("100.64.0.6" to server()))).search()
        assertTrue(found.isEmpty())
    }

    @Test fun wordsMatchWindows() {
        assertEquals("Keepfin Server 1.0.0 · home network · not set up yet", app.keepfin.ui.server.foundServerLine(FoundServer("u", "1.0.0", true)))
    }
}
