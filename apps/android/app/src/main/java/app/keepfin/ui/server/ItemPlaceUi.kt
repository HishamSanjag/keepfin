package app.keepfin.ui.server

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cloud
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CloudUpload
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.LibraryItem
import app.keepfin.core.places.CardMark
import app.keepfin.core.places.ItemPlace
import app.keepfin.core.places.ItemPlaces
import app.keepfin.core.places.OtherHolder
import app.keepfin.core.places.PlaceInput
import app.keepfin.core.places.PlaceKind
import app.keepfin.net.NetRuntime
import app.keepfin.ui.theme.Studio
import app.keepfin.where.WhereFilesSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The place state of an item on this phone, drawn on the card (dev-docs/plans/FILES-AND-PLACES.md section 6). The facts come from what the phone
// really knows; the state, the words and the mark are the shared core's (core/places), the same as on Windows.

const val THIS_PHONE = "this phone"

object PlaceTags {
    fun line(id: String) = "place-line-$id"
    fun mark(id: String) = "place-mark-$id"
}

/** The facts about one item: the file is here unless [remote]; the server holds what it uploaded or what it lists; [others] are paired devices that hold it. */
internal fun placeInput(marks: ServerMarks, itemId: String, remote: Boolean, others: List<OtherHolder> = emptyList()): PlaceInput = PlaceInput(
    fileHere = !remote,
    comingProgress = marks.coming[itemId],
    serverHolds = marks.connected && (remote || itemId !in marks.waitingUpload),
    serverReachable = marks.connected && !marks.offline,
    others = others,
    noRoomOnServer = itemId in marks.noRoom,
    withServer = marks.connected,
)

/** The paired devices the library says hold [itemId], as the core wants them. Blocking: call off the main thread. */
internal fun otherHolders(where: WhereFilesSource?, itemId: String): List<OtherHolder> = runCatching {
    val holders = where?.placesOf(itemId).orEmpty().filter { !it.thisDevice && it.deviceId != null }
    val service = NetRuntime.peek()
    val library = NetRuntime.libraries().firstOrNull()
    val candidates = if (service != null && library != null) service.playCandidates(library.libraryId) else emptyList()
    holders.map { h ->
        val c = candidates.firstOrNull { it.deviceId == h.deviceId }
        OtherHolder(h.name, "device", reachable = c?.reachable ?: !h.offline, playable = c?.offersMedia ?: false)
    }
}.getOrDefault(emptyList())

/** The place of [item] now, or null while no server is connected (the card then says nothing, or the paired-device hint). Follows the server and the devices. */
@Composable
fun rememberItemPlace(item: LibraryItem, where: WhereFilesSource?): ItemPlace? {
    val marks = LocalServerMarks.current
    val needOthers = marks.connected && item.remote && marks.offline
    val others by produceState(emptyList<OtherHolder>(), item.id, needOthers, where) {
        value = if (needOthers) withContext(Dispatchers.IO) { otherHolders(where, item.id) } else emptyList()
    }
    return remember(marks, item.id, item.remote, others) { if (marks.connected) ItemPlaces.itemPlace(placeInput(marks, item.id, item.remote, others)) else null }
}

/** The small line under a card. Nothing for a file that is here and held elsewhere too; the line of "Only on this phone" while a server is connected. */
fun placeLine(place: ItemPlace): String? = if (place.kind == PlaceKind.OnThisDevice) null else ItemPlaces.line(place, THIS_PHONE)

@Composable
fun PlaceLine(itemId: String, place: ItemPlace?, modifier: Modifier = Modifier) {
    val text = place?.let(::placeLine) ?: return
    val dimmed = place.kind == PlaceKind.Unreachable
    Text(
        text, style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = if (dimmed) .6f else 1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = modifier.padding(top = 1.dp).testTag(PlaceTags.line(itemId)),
    )
}

/** The small mark at the end of a card, by the core's mark for the state; a dimmed mark says why in its description. */
@Composable
fun PlaceMark(itemId: String, place: ItemPlace?) {
    place ?: return
    val mark = ItemPlaces.mark(place)
    if (mark == CardMark.None) return
    val said = placeLine(place).orEmpty() + (ItemPlaces.reasonWords(place)?.let { " · $it" } ?: "")
    val tag = Modifier.padding(horizontal = 6.dp).size(16.dp).testTag(PlaceTags.mark(itemId)).semantics { contentDescription = said }
    val tint = MaterialTheme.colorScheme.onSurfaceVariant
    when (mark) {
        CardMark.Cloud -> Icon(Icons.Outlined.Cloud, contentDescription = null, tint = tint, modifier = tag)
        CardMark.Place -> Icon(Icons.Outlined.Devices, contentDescription = null, tint = tint, modifier = tag)
        CardMark.Dimmed -> Icon(Icons.Outlined.CloudOff, contentDescription = null, tint = tint.copy(alpha = .6f), modifier = tag)
        CardMark.UpArrow -> Icon(Icons.Outlined.CloudUpload, contentDescription = null, tint = Studio.colors.warning, modifier = tag)
        CardMark.Warning -> Icon(Icons.Outlined.WarningAmber, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = tag)
        CardMark.Progress ->
            if (place.progress >= 0) CircularProgressIndicator(progress = { place.progress / 100f }, strokeWidth = 2.dp, modifier = tag)
            else CircularProgressIndicator(strokeWidth = 2.dp, modifier = tag)
        CardMark.None -> {}
    }
}
