package app.keepfin.server

import app.keepfin.cloud.SecretBox
import app.keepfin.folder.writeLocalAtomic
import java.io.File
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject

// The phone's connection to a Keepfin Server on disk: `server.json` says which server, person and library, and the addresses it answers
// at; the token is kept only encrypted with the Android Keystore. Forgetting the connection never touches the library.
// Port of packages/engine/server/serverAccount.ts, with a list of addresses (home, Tailscale) instead of one.

class ServerConnection(
    /** The addresses the server answers at, the one that worked last first. */
    val urls: List<String>,
    val serverId: String,
    val personId: String,
    val libraryId: String,
    val deviceId: String,
    /** What the person typed to sign in (shown as who is connected). */
    val personName: String?,
)

class ServerAccountError(message: String) : Exception(message)

internal class ServerAccount(
    private val dir: File,
    private val box: SecretBox,
    private val platform: String = "android",
    /** Tests replace the sign-in request. */
    private val enroll: (url: String, name: String, platform: String, person: String, password: String) -> Enrolled = { url, name, p, person, password -> enrollDevice(url, name, p, person, password) },
) {
    private val file = File(dir, "server.json")

    /** Enrolls this device and keeps the connection. The password is used once and never kept. */
    fun connect(url: String, deviceName: String, person: String, password: String): ServerConnection {
        val (base, enrolled) = enrollAt(url, deviceName, person, password)
        val connection = ServerConnection(listOf(base), enrolled.serverId, enrolled.personId, enrolled.libraryId, enrolled.deviceId, person)
        write(connection, sealed(enrolled.token))
        return connection
    }

    /** A new sign-in for the kept connection (the server signed this phone out). A refusal, another server or another person changes nothing. */
    fun signInAgain(url: String, deviceName: String, person: String, password: String): ServerConnection {
        val (base, enrolled) = enrollAt(url, deviceName, person, password)
        val kept = connection() ?: throw ServerAccountError("This phone is not using a server.")
        if (kept.serverId != enrolled.serverId) throw ServerAccountError("That is a different server.")
        if (kept.personId != enrolled.personId) throw ServerAccountError("Sign in as ${kept.personName ?: "the same person"}. To use another person's library, leave the server first.")
        val connection = ServerConnection(listOf(base) + kept.urls.filter { it != base }, kept.serverId, kept.personId, kept.libraryId, enrolled.deviceId, kept.personName ?: person)
        write(connection, sealed(enrolled.token))
        return connection
    }

    private fun sealed(token: String): String = Base64.getEncoder().encodeToString(box.encrypt(token))

    private fun enrollAt(url: String, deviceName: String, person: String, password: String): Pair<String, Enrolled> {
        val base = normalizeServerUrl(url) ?: throw ServerAccountError("That is not an address of a server. Use something like http://192.168.1.20:8080.")
        if (!serverAddressAllowed(base)) throw ServerAccountError(HTTPS_NEEDED)
        if (!box.available()) throw ServerAccountError("This phone cannot keep the sign-in safe, so the server was not connected.")
        return base to enroll(base, deviceName, platform, person, password)
    }

    /** The kept connection, or null. */
    fun connection(): ServerConnection? = read()?.first

    /** The token of the kept connection; null when there is none or the Keystore cannot read it (the person signs in again). */
    fun token(): String? {
        val stored = read() ?: return null
        return try { box.decrypt(Base64.getDecoder().decode(stored.second)) } catch (e: Exception) { null }
    }

    /** Remembers another address of the same server (home, Tailscale name); the order is kept as given, new ones last. */
    fun addAddress(url: String): Boolean {
        val base = normalizeServerUrl(url) ?: return false
        if (!serverAddressAllowed(base)) throw ServerAccountError(HTTPS_NEEDED)
        val (conn, blob) = read() ?: return false
        if (base in conn.urls) return true
        write(ServerConnection(conn.urls + base, conn.serverId, conn.personId, conn.libraryId, conn.deviceId, conn.personName), blob)
        return true
    }

    fun removeAddress(url: String) {
        val (conn, blob) = read() ?: return
        if (conn.urls.size <= 1) return
        write(ServerConnection(conn.urls.filter { it != url }, conn.serverId, conn.personId, conn.libraryId, conn.deviceId, conn.personName), blob)
    }

    /** Puts the address that answered first, so the next try starts there. */
    fun prefer(url: String) {
        val (conn, blob) = read() ?: return
        if (conn.urls.firstOrNull() == url || url !in conn.urls) return
        write(ServerConnection(listOf(url) + conn.urls.filter { it != url }, conn.serverId, conn.personId, conn.libraryId, conn.deviceId, conn.personName), blob)
    }

    /** Forgets the server on this phone; the library and its files stay. */
    fun disconnect() {
        file.delete()
    }

    private fun write(c: ServerConnection, tokenBlob: String) {
        dir.mkdirs()
        val json = JSONObject().put("v", 1).put("urls", JSONArray(c.urls)).put("serverId", c.serverId).put("personId", c.personId).put("libraryId", c.libraryId).put("deviceId", c.deviceId)
            .put("token", tokenBlob).apply { c.personName?.let { put("personName", it) } }
        writeLocalAtomic(file, json.toString().toByteArray(Charsets.UTF_8))
    }

    private fun read(): Pair<ServerConnection, String>? = try {
        val o = JSONObject(file.readText(Charsets.UTF_8))
        val urls = o.getJSONArray("urls").let { a -> (0 until a.length()).map { a.getString(it) } }
        if (o.optInt("v") != 1 || urls.isEmpty() || o.optString("token").isEmpty()) null
        else ServerConnection(urls, o.getString("serverId"), o.getString("personId"), o.getString("libraryId"), o.getString("deviceId"), o.optString("personName").ifEmpty { null }) to o.getString("token")
    } catch (e: Exception) {
        null
    }
}
