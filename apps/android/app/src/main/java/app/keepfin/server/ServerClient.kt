package app.keepfin.server

import app.keepfin.net.PeerHttp
import app.keepfin.net.PeerHttpError
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.BufferedSink
import okio.source
import org.json.JSONObject

// The phone's connection to a Keepfin Server: the same surface as the device client ([PeerHttp]), so the sync, join and transfer code runs
// unchanged. Paths of the device protocol are mapped to the server's routes and every request carries the device's token.
// Port of packages/engine/server/serverClient.ts.

/** The server does not know this device's token (401): the app asks the person to sign in again. */
class ServerSignedOut : RuntimeException("This device is not signed in to the server.")

/** The server removed this device or its person (410): the app forgets the server and keeps its own library. Nothing is deleted. */
class ServerRemoved : RuntimeException("This device was removed from the server.")

/** `/v1/...` of the device protocol becomes the server's `/api/v1/sync/...`; other paths are used as they are. */
fun serverPath(path: String): String = if (path.startsWith("/v1/")) "/api/v1/sync/${path.removePrefix("/v1/")}" else path

/** The address a person typed, as an http(s) base without a trailing slash; null when it is not one. */
fun normalizeServerUrl(text: String): String? {
    val typed = text.trim()
    if (typed.isEmpty()) return null
    val withScheme = if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(typed)) typed else "http://$typed"
    val url = withScheme.toHttpUrlOrNull() ?: return null
    val path = url.encodedPath.trimEnd('/')
    return "${url.scheme}://${url.host.let { if (it.contains(':')) "[$it]" else it }}${if (url.port != HttpUrl.defaultPort(url.scheme)) ":${url.port}" else ""}$path"
}

class ServerClient(
    baseUrl: String,
    private val token: String?,
    private val http: OkHttpClient = shared,
) : PeerHttp {
    private val base: HttpUrl = baseUrl.toHttpUrlOrNull() ?: throw IllegalArgumentException("Bad server address.")
    private val prefix = base.encodedPath.trimEnd('/')

    val url: String get() = baseUrl()

    private fun baseUrl(): String = base.toString().trimEnd('/')

    private fun urlOf(path: String): HttpUrl {
        val mapped = prefix + serverPath(path)
        return base.newBuilder().encodedPath("/").build().resolve(mapped.trimStart('/'))
            ?: throw IllegalArgumentException("Bad path.")
    }

    /** Nothing leaves this phone for a plain-http address that is not private or Tailscale (decision S12). */
    private fun requireAllowed() {
        if (!serverAddressAllowed(baseUrl())) throw PeerHttpError(400, "https", HTTPS_NEEDED)
    }

    private fun authorized(builder: Request.Builder): Request.Builder = builder.apply { token?.let { header("authorization", "Bearer $it") } }

    /** Sends a request; 401 throws [ServerSignedOut] and 410 throws [ServerRemoved]; other statuses are the caller's to read. */
    override fun request(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response {
        requireAllowed()
        pullAsPost(method, path)?.let { (postPath, vector) ->
            if (!postPullMissing) {
                val answer = send("POST", postPath, JSONObject().put("vector", vector), null, 0, headers, timeoutMs)
                // an older server has no such route: its GET with the vector in the address is used (and remembered)
                if (answer.code != 404) return answer
                answer.close()
                postPullMissing = true
            }
        }
        return send(method, path, json, body, contentLength, headers, timeoutMs)
    }

    /** True once the server answered 404 to the POST pull: it is an older server. */
    @Volatile private var postPullMissing = false

    private fun send(method: String, path: String, json: JSONObject?, body: InputStream?, contentLength: Long, headers: Map<String, String>, timeoutMs: Long): Response {
        val payload: RequestBody? = when {
            json != null -> json.toString().toRequestBody("application/json".toMediaType())
            body != null -> object : RequestBody() {
                override fun contentType() = "application/octet-stream".toMediaType()
                override fun contentLength() = contentLength
                override fun writeTo(sink: BufferedSink) {
                    body.source().use { sink.writeAll(it) }
                }
            }
            method == "POST" || method == "PUT" -> ByteArray(0).toRequestBody(null)
            else -> null
        }
        val builder = authorized(Request.Builder().url(urlOf(path)).method(method, payload))
        for ((k, v) in headers) builder.header(k, v)
        val response = http.newBuilder().readTimeout(timeoutMs, TimeUnit.MILLISECONDS).build().newCall(builder.build()).execute()
        if (response.code == 401 || response.code == 410) {
            response.close()
            throw if (response.code == 410) ServerRemoved() else ServerSignedOut()
        }
        return response
    }

    /** A request whose answer is JSON; a status of 400 or more throws [PeerHttpError] with the server's words. */
    override fun json(method: String, path: String, json: JSONObject?, timeoutMs: Long): JSONObject {
        request(method, path, json = json, timeoutMs = timeoutMs).use { response ->
            val bytes = readLimited(response.body!!.byteStream(), 4 * 1024 * 1024)
            val parsed = try { if (bytes.isEmpty()) JSONObject() else JSONObject(String(bytes, Charsets.UTF_8)) } catch (e: Exception) { JSONObject() }
            if (response.code >= 400) {
                val code = parsed.optString("error", "error")
                throw PeerHttpError(response.code, code, parsed.optString("message").ifEmpty { code.takeIf { it != "error" } ?: "The server answered ${response.code}." }, parsed)
            }
            return parsed
        }
    }

    /** The WebSocket of change notices; [onClose] runs when it ends for any reason. */
    override fun events(onMessage: (String) -> Unit, onClose: () -> Unit): WebSocket {
        requireAllowed()
        val client = http.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(30, TimeUnit.SECONDS).build()
        val request = authorized(Request.Builder().url(urlOf("/v1/events"))).build()
        return client.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = onMessage(text)
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = onClose()
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = onClose()
        })
    }

    companion object {
        /** One pool for every server client: no proxy tricks, no redirects (a redirect would carry the token elsewhere). */
        val shared: OkHttpClient = OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .build()

        private const val PULL_MARK = "/segments?vector="

        /** The pull the device protocol issues as a GET with the whole vector in the address, as the server's POST route and its body; null for any other request. */
        internal fun pullAsPost(method: String, path: String): Pair<String, String>? {
            if (method != "GET" || !path.startsWith("/v1/libraries/")) return null
            val at = path.indexOf(PULL_MARK)
            if (at < 0 || path.indexOf('/', "/v1/libraries/".length) != at) return null
            val vector = java.net.URLDecoder.decode(path.substring(at + PULL_MARK.length), "UTF-8")
            return "${path.substring(0, at)}/segments/pull" to vector
        }

        fun readLimited(input: InputStream, max: Int): ByteArray {
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(8192)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                if (out.size() > max) throw IOException("The answer is too large.")
            }
            return out.toByteArray()
        }
    }
}

class Enrolled(val deviceId: String, val token: String, val personId: String, val libraryId: String, val serverId: String)

/** Enrolls this device with a person's name and password: the one request that is not bearer. A 401 here means a wrong password. */
fun enrollDevice(url: String, name: String, platform: String, person: String, password: String, http: OkHttpClient = ServerClient.shared): Enrolled {
    val client = ServerClient(url, null, http)
    val body = JSONObject().put("name", name).put("platform", platform).put("person", person).put("password", password)
    val response = try {
        client.request("POST", "/api/v1/devices", json = body, timeoutMs = 15_000)
    } catch (e: ServerSignedOut) {
        throw PeerHttpError(401, "password", "The name or password is not right.")
    }
    response.use {
        val bytes = ServerClient.readLimited(it.body!!.byteStream(), 1024 * 1024)
        val parsed = try { JSONObject(String(bytes, Charsets.UTF_8)) } catch (e: Exception) { JSONObject() }
        if (it.code >= 400 || parsed.optString("token").isEmpty()) {
            throw PeerHttpError(it.code, "enroll", parsed.optString("error").ifEmpty { "This address did not answer like a Keepfin Server." })
        }
        return Enrolled(parsed.getString("deviceId"), parsed.getString("token"), parsed.getString("personId"), parsed.getString("libraryId"), parsed.getString("serverId"))
    }
}
