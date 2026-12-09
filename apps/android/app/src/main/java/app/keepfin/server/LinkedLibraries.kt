package app.keepfin.server

import app.keepfin.folder.writeLocalAtomic
import java.io.File
import org.json.JSONObject

// Which person of a server each library on this phone belongs to, so one person's library is never combined into another's.
// Port of packages/engine/server/linkedLibraries.ts.

internal class LibraryOwner(val personId: String, val personName: String?)

internal class LinkedLibraries(private val file: File) {
    private fun read(): JSONObject = runCatching { JSONObject(file.readText()) }.getOrDefault(JSONObject())

    /** The person of that server this library was linked to, if it ever was. */
    fun owner(serverId: String, libraryId: String): LibraryOwner? {
        val known = read().optJSONObject(serverId)?.optJSONObject(libraryId) ?: return null
        val personId = known.optString("personId").takeIf { it.isNotEmpty() } ?: return null
        return LibraryOwner(personId, known.optString("personName").takeIf { it.isNotEmpty() })
    }

    /** Leaving a server forgets which libraries it knew. */
    fun forget(serverId: String) {
        val saved = read()
        if (!saved.has(serverId)) return
        saved.remove(serverId)
        writeLocalAtomic(file, saved.toString().toByteArray())
    }

    fun note(serverId: String, libraryId: String, owner: LibraryOwner) {
        val known = owner(serverId, libraryId)
        if (known?.personId == owner.personId && known.personName == owner.personName) return
        val saved = read()
        val server = saved.optJSONObject(serverId) ?: JSONObject()
        server.put(libraryId, JSONObject().put("personId", owner.personId).apply { owner.personName?.let { put("personName", it) } })
        saved.put(serverId, server)
        writeLocalAtomic(file, saved.toString().toByteArray())
    }
}

/** The refusal shown when the phone's library is another person's on the server. */
internal fun someoneElsesLibrary(owner: LibraryOwner) =
    "This library is ${owner.personName ?: "another person"}'s on this server, so Keepfin does not combine it with yours. It stays as it is. To use Keepfin as yourself on this phone for now, open the server's web page."
