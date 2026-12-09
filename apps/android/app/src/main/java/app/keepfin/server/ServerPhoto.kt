package app.keepfin.server

import app.keepfin.net.PeerHttp
import java.io.File

/** The signed-in person's profile photo for the account button, kept in a file so it also shows while the server is off. */
class ServerPhoto(private val dir: File) {
    private val file = File(dir, "photo")
    private val tag = File(dir, "photo.etag")

    /** The photo file, or null for initials. */
    fun file(): File? = file.takeIf { it.isFile && it.length() > 0 }

    /** Asks the server (a tiny 304 when nothing changed); true when the photo changed. An older server without the route keeps what is shown. */
    fun refresh(client: PeerHttp): Boolean {
        val known = tag.takeIf { it.isFile && file.isFile }?.readText()
        client.request("GET", "/api/v1/me/photo", headers = known?.let { mapOf("If-None-Match" to it) } ?: emptyMap(), timeoutMs = 15_000L).use { r ->
            return when (r.code) {
                200 -> {
                    val type = r.header("Content-Type").orEmpty()
                    val bytes = r.body?.bytes() ?: return false
                    if (!type.startsWith("image/") || bytes.isEmpty() || bytes.size > MAX_BYTES) return false
                    dir.mkdirs()
                    val part = File(dir, "photo.part")
                    part.writeBytes(bytes)
                    if (!part.renameTo(file)) { file.delete(); part.renameTo(file) }
                    tag.writeText(r.header("ETag").orEmpty())
                    true
                }
                404 -> file.exists().also { clear() }
                else -> false
            }
        }
    }

    fun clear() {
        file.delete()
        tag.delete()
    }

    private companion object {
        const val MAX_BYTES = 2 * 1024 * 1024
    }
}
