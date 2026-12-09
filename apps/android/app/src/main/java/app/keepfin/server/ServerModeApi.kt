package app.keepfin.server

import app.keepfin.merge.CombinePreview
import app.keepfin.net.OutgoingJob
import kotlinx.coroutines.flow.StateFlow

// What the screens use of server mode (dev-docs/plans/SERVER-MODE.md). The same shapes as packages/shared/serverMode.ts. The token never
// leaves this package; screens see who is connected and what the connection is doing.

/** The server this phone is signed in to. [urls] are the addresses it answers at, the one that worked last first. */
/** [photo]: the person's profile photo file (null: initials); [photoVersion] changes when it does. */
data class ServerConnectionInfo(val urls: List<String>, val personName: String?, val libraryId: String, val photo: String? = null, val photoVersion: Long = 0, val backups: List<ServerBackup> = emptyList())

/** An item whose file the server had no room for: "Only on this phone · no room on the server". */
data class NotOnServerItem(val itemId: String, val message: String)

data class ServerModeState(
    val connection: ServerConnectionInfo? = null,
    val status: ServerStatus = ServerStatus(),
    val notOnServer: List<NotOnServerItem> = emptyList(),
    /** The library this phone holds is not the server's yet: show the Combine review ([ServerModeApi.combinePreview]). */
    val needsCombine: Boolean = false,
    /** Downloads go to this phone even while the server is reachable (off by default). */
    val downloadHere: Boolean = false,
    /** Files the phone does not hold play from the server now. */
    val canStream: Boolean = false,
    /** Items whose file only this phone holds and the server does not yet: the library marks them "waiting to upload". */
    val waitingUpload: Set<String> = emptySet(),
    /** Items whose file is coming to this phone now, with the percent (-1 while not known). */
    val coming: Map<String, Int> = emptyMap(),
    /** The person paused using the server: the sign-in and the library stay, the link is stopped. */
    val paused: Boolean = false,
)

/** The server's history records and the ids this phone sent (they are listed once, as this phone's own). */
data class HistoryState(val records: List<HistoryRecord> = emptyList(), val sent: Set<String> = emptySet())

/** What only the server holds: [items] and their [bytes] (not on this phone). */
data class OnlyOnServer(val items: Long = 0, val bytes: Long = 0)

/** What this phone keeps of the server's files: [chosenBytes] is what the person marked "Always on this phone", [autoBytes] what the automatic part holds, [capBytes] the automatic size. */
data class KeepUsage(val chosenBytes: Long = 0, val autoBytes: Long = 0, val capBytes: Long = 0, val freeBytes: Long? = null)

/** [joining]: the phone's library was empty and it is taking the server's as its own. [needsCombine]: it holds a library already; show the review. */
data class ServerConnectResult(val state: ServerModeState, val joining: Boolean = false, val needsCombine: Boolean = false)

interface ServerModeApi {
    val state: StateFlow<ServerModeState>

    /** The downloads this phone sent to the server (the server's view of each), newest first. */
    val jobs: StateFlow<List<OutgoingJob>>

    /** Signs in and keeps the connection. Blocks (network): call off the main thread. Throws [ServerAccountError] or [app.keepfin.net.PeerHttpError] with words for the person. */
    fun connect(url: String, person: String, password: String, deviceName: String? = null): ServerConnectResult

    fun syncNow()

    /** Looks for Keepfin Servers on the home network. Blocks (network): call off the main thread. */
    fun findServers(): List<FoundServer> = emptyList()

    /** Forgets the server without any other step; the library and its files stay on this phone as its own. [leave] is what the screens offer. */
    fun disconnect()

    /** Pause using the server: the sign-in and the library binding stay, the link stops. Nothing is deleted. */
    fun pause() {}

    /** Starts using the server again after [pause]; the link carries on where it stopped. */
    fun resume() {}

    /** Leave the server (and "Forget the server" once removed): this phone's library becomes its own, the sign-in is forgotten. Blocks: call off the main thread. Returns words when it could not finish, else null. */
    fun leave(): String? { disconnect(); return null }

    /** The items only the server holds. Reads the library: call off the main thread. */
    fun onlyOnServer(): OnlyOnServer = OnlyOnServer()

    /** The items this phone holds a file of (what Leave keeps). Call off the main thread. */
    fun heldHere(): Long = 0

    /** Brings every item only the server holds to this phone, then returns how many are still to come. Blocks (network): call off the main thread. */
    fun getOnlyOnServer(): Int = 0

    /** "Get it on this phone": the items come now and are kept as the person's choice until they are let go. */
    fun getItems(itemIds: List<String>) {}

    /** "Remove from this phone": only files the server confirms it holds go. Blocks (network): call off the main thread. */
    fun removeFromPhone(itemIds: List<String>): RemoveOutcome = RemoveOutcome(0, 0, itemIds.size)

    /** What "Free up space on this phone" would remove, and with [apply] removes it. Blocks (network): call off the main thread. */
    fun freeUp(apply: Boolean): RemoveOutcome = RemoveOutcome(0, 0, 0)

    /** Another address of the same server (home, Tailscale); the app uses whichever answers first. False when it is not an address; throws [ServerAccountError] ([HTTPS_NEEDED]) for a plain-http address that is not private or Tailscale. */
    fun addAddress(url: String): Boolean
    fun removeAddress(url: String)

    /** The Combine review with the server as the other device ([app.keepfin.merge.MergeService.state] carries its progress). */
    fun combinePreview(): CombinePreview
    fun combineStart(keepMine: Boolean = false)
    fun combineCancel()

    /** What the keep rules hold now; reads the library: call off the main thread. */
    fun keepUsage(): KeepUsage = KeepUsage()

    fun keepRules(): KeepRules
    fun setKeepRules(rules: KeepRules)

    /** "Keep on this phone" for one item. */
    fun setItemAlways(itemId: String, always: Boolean)

    fun setDownloadHere(on: Boolean)

    /** Removes a finished or refused download row. */
    fun dismissJob(requestId: String)

    /** What the server's view of a download adds: the item it became, its picture, when it finished. */
    fun jobExtra(requestId: String): ServerJobExtra? = null

    /** Pause, resume, cancel or retry a download on the server. Returns words when it could not (the server is off), else null. Blocks (network): call off the main thread. */
    fun jobAction(requestId: String, verb: String): String? = null

    /** The picture of a server download; null when there is none. Blocks: call off the main thread. */
    fun jobPicture(requestId: String): java.io.File? = null

    /** "Download on this phone instead": the same request runs here and is cancelled on the server when it can be reached. Returns words when it could not start. Blocks. */
    fun downloadHereInstead(requestId: String): String? = null

    /** The download history of the person, from the server; this phone's own finished downloads are sent to it. */
    val history: StateFlow<HistoryState> get() = kotlinx.coroutines.flow.MutableStateFlow(HistoryState())

    /** Removes a row from the history everywhere (a tombstone on the server). Never touches media. */
    fun removeHistory(id: String) {}

    /** The spaces other people shared with this person: the last list from the server, readable offline. */
    val shared: StateFlow<SharedState>

    /** Items of a shared space after [after] (item id order), from the snapshot: never waits for the network. */
    fun sharedItems(spaceId: String, after: String? = null, limit: Int = 200): List<SharedItem>

    /** "Keep on this phone" for a shared space: its files come to a private cache here. Off removes them at once. */
    fun setSharedKeep(spaceId: String, on: Boolean)

    /** Favourite a shared item. Blocks (network): call off the main thread. Throws [SharedNeedsServer] while the server is not reachable. */
    fun sharedFavorite(itemId: String, on: Boolean)

    /** Adds a shared item to one of the person's own playlists. Same rules as [sharedFavorite]. */
    fun sharedAddToPlaylist(itemId: String, playlistId: String)

    /** The cover of a shared item: the cached file, else fetched when the server answers. Blocks; null when there is none. */
    fun sharedArt(itemId: String): java.io.File?
}
