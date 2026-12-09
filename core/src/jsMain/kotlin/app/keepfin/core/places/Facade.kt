@file:OptIn(ExperimentalJsExport::class)

package app.keepfin.core.places

import app.keepfin.core.sync.JArr
import app.keepfin.core.sync.JBool
import app.keepfin.core.sync.JNull
import app.keepfin.core.sync.JNum
import app.keepfin.core.sync.JStr
import app.keepfin.core.sync.Jv
import app.keepfin.core.sync.encodeCanonical
import app.keepfin.core.sync.jObj

// The JavaScript surface of the places core (packages/shared/core/places.ts is the only importer). Facts arrive as plain values and
// arrays (one entry per other holder), results go back as JSON text. "No value" is null.

private fun str(v: String?): Jv = if (v == null) JNull else JStr(v)

private fun input(
    fileHere: Boolean, missingHere: Boolean, comingProgress: Int?, serverHolds: Boolean, serverReachable: Boolean,
    names: Array<String>, kinds: Array<String>, reachable: Array<Boolean>, playable: Array<Boolean>, noRoomOnServer: Boolean,
    withServer: Boolean = serverHolds || serverReachable,
) = PlaceInput(
    fileHere, missingHere, comingProgress, serverHolds, serverReachable,
    names.indices.map { OtherHolder(names[it], kinds[it], reachable[it], playable[it]) }, noRoomOnServer, withServer,
)

@JsExport
fun placesItemPlace(
    fileHere: Boolean, missingHere: Boolean, comingProgress: Int?, serverHolds: Boolean, serverReachable: Boolean,
    names: Array<String>, kinds: Array<String>, reachable: Array<Boolean>, playable: Array<Boolean>, noRoomOnServer: Boolean, device: String,
): String {
    val place = ItemPlaces.itemPlace(input(fileHere, missingHere, comingProgress, serverHolds, serverReachable, names, kinds, reachable, playable, noRoomOnServer))
    return encodeCanonical(
        jObj(
            "kind" to JStr(place.kind.id), "place" to str(place.place), "reason" to str(ItemPlaces.reasonWords(place)),
            "progress" to JNum(place.progress.toLong()), "noRoomOnServer" to JBool(place.noRoomOnServer), "plays" to JBool(place.plays),
            "mark" to JStr(ItemPlaces.mark(place).id), "line" to JStr(ItemPlaces.line(place, device)),
        ),
    )
}

@JsExport
fun placesItemActions(
    fileHere: Boolean, missingHere: Boolean, comingProgress: Int?, serverHolds: Boolean, serverReachable: Boolean,
    names: Array<String>, kinds: Array<String>, reachable: Array<Boolean>, playable: Array<Boolean>, withServer: Boolean, kept: Boolean, device: String,
): String {
    val facts = input(fileHere, missingHere, comingProgress, serverHolds, serverReachable, names, kinds, reachable, playable, false, withServer)
    val actions = ItemActions.itemActions(ActionInput(facts, kept), device)
    return encodeCanonical(JArr(actions.map { jObj("id" to JStr(it.id), "label" to JStr(it.label), "enabled" to JBool(it.enabled), "reason" to str(it.reason)) }))
}

@JsExport fun placesFreeUpButton(device: String): String = FreeUpWords.button(device)
@JsExport fun placesFreeUpConfirm(bytes: Double, hasServer: Boolean): String = FreeUpWords.confirm(bytes.toLong(), hasServer)
@JsExport fun placesFreeUpNothing(): String = FreeUpWords.NOTHING
@JsExport fun placesFreeUpDone(bytes: Double, files: Double): String = FreeUpWords.done(bytes.toLong(), files.toLong())

@JsExport fun placesKeepOn(device: String): String = Vocabulary.keepOn(device)
@JsExport fun placesStopKeeping(device: String): String = Vocabulary.stopKeeping(device)
@JsExport fun placesOnlyOn(device: String): String = Vocabulary.onlyOn(device)
@JsExport fun placesDeviceMusic(device: String): String = Vocabulary.deviceMusic(device)

// ---- the status button -------------------------------------------------------------------------------------------------------

@JsExport fun placesLinkRoute(address: String): String = LinkWords.route(address)

@JsExport
fun placesLinkView(state: String, route: String, device: String): String {
    val v = LinkWords.view(state, route, device)
    val m = LinkWords.menu(v.kind)
    return encodeCanonical(
        jObj(
            "kind" to JStr(v.kind), "label" to JStr(v.label), "detail" to JStr(v.detail), "tone" to JStr(v.tone),
            "pause" to str(m.pause), "leave" to str(m.leave), "forget" to str(m.forget),
        ),
    )
}

/** The status pill's words, or "" when nothing shows. */
@JsExport fun placesLinkPill(state: String, device: String, roomy: Boolean): String = LinkWords.pill(state, device, roomy).orEmpty()

@JsExport fun placesPillSyncDelayMs(): Int = LinkWords.PILL_SYNC_DELAY_MS.toInt()

private fun dialog(d: Dialog): String =
    encodeCanonical(jObj("message" to JStr(d.message), "primary" to JStr(d.primary), "secondary" to str(d.secondary), "cancel" to str(d.cancel)))

@JsExport fun placesPauseDialog(onlyOnServer: Double, sizeText: String, device: String): String = dialog(LinkWords.pauseDialog(onlyOnServer.toLong(), sizeText, device))
@JsExport fun placesLeaveDialog(held: Double, onlyOnServer: Double, device: String): String = dialog(LinkWords.leaveDialog(held.toLong(), onlyOnServer.toLong(), device))
@JsExport fun placesRemovedDialog(device: String): String = dialog(LinkWords.removedDialog(device))
