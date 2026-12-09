package app.keepfin.core.places

// An item on one device: the one plain state it is in and the words and mark for it (dev-docs/plans/FILES-AND-PLACES.md, section 6).
// Pure: the apps gather the facts (what each place's records say, what is reachable) and the core decides the same way for both.

/** A place other than this device and the server that holds the item. [kind] is device, drive or cloud. A drive or a cloud copy never plays. */
class OtherHolder(val name: String, val kind: String, val reachable: Boolean, val playable: Boolean)

/**
 * The facts about one item on this device.
 * [fileHere]: the file is on this device. [missingHere]: this device's records say it holds the file, but the file is gone.
 * [comingProgress]: the file is being copied here (percent 0 to 100, or -1 when unknown); null when it is not.
 * [serverHolds] / [serverReachable]: the server's records say it holds it; the server can be reached now.
 * [noRoomOnServer]: the server refused the file for lack of room.
 * [withServer]: this device uses a server now (connected, not paused); Keep and Get work only through it.
 */
class PlaceInput(
    val fileHere: Boolean,
    val missingHere: Boolean = false,
    val comingProgress: Int? = null,
    val serverHolds: Boolean = false,
    val serverReachable: Boolean = false,
    val others: List<OtherHolder> = emptyList(),
    val noRoomOnServer: Boolean = false,
    val withServer: Boolean = serverHolds || serverReachable,
)

enum class PlaceKind(val id: String) {
    OnThisDevice("here"),
    OnYourServer("server"),
    OnPlace("place"),
    Unreachable("unreachable"),
    ComingHere("coming"),
    OnlyHere("onlyHere"),
    FileMissing("missing"),
}

/** The mark on the card: none, cloud, place (the place's own mark), dimmed (with the reason), progress, upArrow, warning. */
enum class CardMark(val id: String) { None("none"), Cloud("cloud"), Place("place"), Dimmed("dimmed"), Progress("progress"), UpArrow("upArrow"), Warning("warning") }

/**
 * [place] is the place named in the state ("your server" or a device or copy name), null for here, coming, only-here and missing.
 * [reason] is why a place cannot be reached. [progress] is the percent coming here (-1 unknown). [plays] says whether the item can be played now.
 */
class ItemPlace(
    val kind: PlaceKind,
    val place: String? = null,
    val reason: String? = null,
    val progress: Int = -1,
    val noRoomOnServer: Boolean = false,
    val plays: Boolean = false,
    val playsNote: String? = null,
)

object ItemPlaces {
    const val SERVER = "your server"

    /**
     * Here wins; then coming; then the file gone; then a place that can be reached (the server first, then a device that allows playing,
     * then one that does not); then the place that holds it but cannot be reached. A file here that no other place holds is only here.
     */
    fun itemPlace(input: PlaceInput): ItemPlace {
        val anyOther = input.serverHolds || input.others.isNotEmpty()
        if (input.fileHere) {
            return if (anyOther) ItemPlace(PlaceKind.OnThisDevice, plays = true)
            else ItemPlace(PlaceKind.OnlyHere, noRoomOnServer = input.noRoomOnServer, plays = true)
        }
        val coming = input.comingProgress
        if (coming != null) return ItemPlace(PlaceKind.ComingHere, progress = coming, plays = anyOther)
        if (!anyOther) return ItemPlace(PlaceKind.FileMissing)
        if (input.serverHolds && input.serverReachable) return ItemPlace(PlaceKind.OnYourServer, SERVER, plays = true)
        val reachable = input.others.filter { it.reachable }
        reachable.firstOrNull { it.playable }?.let { return ItemPlace(PlaceKind.OnPlace, it.name, plays = true) }
        reachable.firstOrNull()?.let {
            val note = if (it.kind == "device") "playing from it is off" else "it keeps a copy but does not play it"
            return ItemPlace(PlaceKind.OnPlace, it.name, playsNote = note)
        }
        if (input.serverHolds) return ItemPlace(PlaceKind.Unreachable, SERVER, "server off")
        return ItemPlace(PlaceKind.Unreachable, input.others[0].name, "not reachable")
    }

    fun mark(place: ItemPlace): CardMark = when (place.kind) {
        PlaceKind.OnThisDevice -> CardMark.None
        PlaceKind.OnYourServer -> CardMark.Cloud
        PlaceKind.OnPlace -> CardMark.Place
        PlaceKind.Unreachable -> CardMark.Dimmed
        PlaceKind.ComingHere -> CardMark.Progress
        PlaceKind.OnlyHere -> CardMark.UpArrow
        PlaceKind.FileMissing -> CardMark.Warning
    }

    /** The small line on the card, [device] being "this PC" or "this phone": "On this PC", "On your server", "On Desk PC · connect to play". */
    fun line(place: ItemPlace, device: String): String = when (place.kind) {
        PlaceKind.OnThisDevice -> "On $device"
        PlaceKind.OnYourServer -> "On your server"
        PlaceKind.OnPlace -> "On " + place.place + (if (place.playsNote != null) " (" + place.playsNote + ")" else "")
        PlaceKind.Unreachable -> "On " + place.place + " · connect to play"
        PlaceKind.ComingHere -> "Coming to $device" + (if (place.progress >= 0) " · " + place.progress + "%" else "")
        PlaceKind.OnlyHere -> "Only on $device" + (if (place.noRoomOnServer) " · no room on the server" else "")
        PlaceKind.FileMissing -> "File missing"
    }

    /** The short reason under a dimmed card: "Server off" or "Not reachable". */
    fun reasonWords(place: ItemPlace): String? = when (place.reason) {
        "server off" -> Vocabulary.SERVER_OFF
        "not reachable" -> "Not reachable"
        else -> null
    }
}
