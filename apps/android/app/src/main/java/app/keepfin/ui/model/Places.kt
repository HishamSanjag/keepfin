package app.keepfin.ui.model

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.SavedStateHandle
import app.keepfin.ui.Destination
import app.keepfin.ui.library.LibraryPlace
import app.keepfin.ui.library.PlaylistKinds

/** Which part of the Library tab shows, and the taps on the tab already open. */
@Stable
class PlacesState(private val saved: SavedStateHandle) {
    var place by mutableStateOf(LibraryPlace.of(saved.get<String>(PLACE)))
        private set
    var playlists by mutableStateOf(PlaylistKinds.entries.firstOrNull { it.wire == saved.get<String>(PLAYLISTS) } ?: PlaylistKinds.All)
        private set

    private val tops = mutableStateMapOf<Destination, Int>()

    /** Goes up when the open tab is tapped again: its lists go to their top. */
    fun top(tab: Destination): Int = tops[tab] ?: saved.get<Int>(TOP + tab.name) ?: 0
    fun goToTop(tab: Destination) { val next = top(tab) + 1; tops[tab] = next; saved[TOP + tab.name] = next }

    fun choose(value: LibraryPlace) { place = value; saved[PLACE] = value.wire }
    fun choose(value: PlaylistKinds) { playlists = value; saved[PLAYLISTS] = value.wire }

    private companion object {
        const val PLACE = "libraryPlace"
        const val PLAYLISTS = "playlistKinds"
        const val TOP = "top-"
    }
}

/** The tab whose page is being composed. */
val LocalTab = staticCompositionLocalOf { Destination.HOME }

/** Goes to the top of [list] when the open tab is tapped again. */
@Composable
fun ScrollToTopOnTap(places: PlacesState, list: LazyListState) {
    val tick = places.top(LocalTab.current)
    var seen by rememberSaveable { mutableStateOf(tick) }
    LaunchedEffect(tick) {
        if (tick != seen) { seen = tick; list.animateScrollToItem(0) }
    }
}
