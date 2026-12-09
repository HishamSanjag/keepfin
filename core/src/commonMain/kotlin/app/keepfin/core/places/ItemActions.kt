package app.keepfin.core.places

import app.keepfin.core.args.Labels
import app.keepfin.core.groupDigits

// The actions of an item, the same in every state: enabled, or greyed with the reason (plan section 6, rule R4).

/** [id] is play, keep, get, remove, delete or where. [reason] is why it is greyed; null when enabled. */
class ItemAction(val id: String, val label: String, val enabled: Boolean, val reason: String? = null)

/** [kept]: the person chose "Keep on this device" for the item. [input] is the same facts the state is decided from. */
class ActionInput(val place: PlaceInput, val kept: Boolean = false)

object ItemActions {
    private fun on(id: String, label: String) = ItemAction(id, label, true)
    private fun off(id: String, label: String, reason: String) = ItemAction(id, label, false, reason)

    /** Play, Keep, Get, Remove, Delete, Where is it? in this order. [device] is "this PC" or "this phone". */
    fun itemActions(input: ActionInput, device: String): List<ItemAction> {
        val p = input.place
        val state = ItemPlaces.itemPlace(p)
        val anyOther = p.serverHolds || p.others.isNotEmpty()
        val reachableOther = (p.serverHolds && p.serverReachable) || p.others.any { it.reachable }
        return listOf(play(state), keep(input, anyOther, reachableOther, device), get(p, state, anyOther, device), remove(input, anyOther, device), on("delete", "Delete"), on("where", "Where is it?"))
    }

    private fun play(state: ItemPlace): ItemAction = when {
        state.plays -> on("play", "Play")
        state.kind == PlaceKind.Unreachable -> off("play", "Play", "Connect to play: " + state.place + " cannot be reached.")
        state.kind == PlaceKind.OnPlace -> off("play", "Play", "Playing from " + state.place + " is off.")
        state.kind == PlaceKind.FileMissing -> off("play", "Play", "The file is missing.")
        else -> off("play", "Play", "Not available yet.")
    }

    private fun keep(input: ActionInput, anyOther: Boolean, reachableOther: Boolean, device: String): ItemAction {
        // without a server nothing leaves this device by itself, so there is nothing to keep it from
        if (!input.place.withServer) return off("keep", "Keep on $device", "Without a server, nothing is removed from $device by itself.")
        if (input.kept) return on("keep", "Stop keeping on $device")
        val label = "Keep on $device"
        return when {
            input.place.fileHere || reachableOther || input.place.comingProgress != null -> on("keep", label)
            anyOther -> off("keep", label, "Connect to a place that holds it first.")
            else -> off("keep", label, "No place holds this file.")
        }
    }

    private fun get(p: PlaceInput, state: ItemPlace, anyOther: Boolean, device: String): ItemAction {
        val label = "Get it on $device"
        return when {
            p.fileHere -> off("get", label, "Already on $device.")
            state.kind == PlaceKind.ComingHere -> off("get", label, "Already on its way.")
            !anyOther -> off("get", label, "No other place holds it.")
            // files come here from the server only; a paired device or a copy plays or keeps its own
            !p.serverHolds || !p.withServer -> off("get", label, "Only files on your server can be brought here.")
            !p.serverReachable -> off("get", label, "Your server cannot be reached right now.")
            else -> on("get", label)
        }
    }

    private fun remove(input: ActionInput, anyOther: Boolean, device: String): ItemAction {
        val label = "Remove from $device"
        return when {
            !input.place.fileHere -> off("remove", label, "It is not on $device.")
            !anyOther -> off("remove", label, "This is the only copy. It stays until another place holds it.")
            input.kept -> off("remove", label, "Stop keeping it on $device first.")
            else -> on("remove", label)
        }
    }
}

/** The words of "Free up space on this PC" (Settings, storage). [device] is "this PC" or "this phone". */
object FreeUpWords {
    fun button(device: String): String = "Free up space on $device"

    /** The line before it runs. [hasServer]: the server is one of the places that keep the files. */
    fun confirm(bytes: Long, hasServer: Boolean): String =
        "Frees " + Labels.formatBytes(bytes.toDouble()) + ". Files stay on " + (if (hasServer) "your server and your other places." else "your other places.")

    /** Shown instead of the button when no file here is held by another place. */
    const val NOTHING = "Nothing to free: every file here is the only copy"

    /** The line after it ran: "Freed 12.4 GB from 340 files." */
    fun done(bytes: Long, files: Long): String =
        "Freed " + Labels.formatBytes(bytes.toDouble()) + " from " + groupDigits(files) + (if (files == 1L) " file." else " files.")
}
