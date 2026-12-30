package app.keepfin.ui.library

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import app.keepfin.ui.components.EmptyArt
import app.keepfin.ui.components.EmptyState
import app.keepfin.ui.home.HomeKind
import app.keepfin.ui.home.HomeShelves
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/** One of Home's mixes as a page: what it holds, to play or shuffle. */
@Composable
fun MixScreen(ui: LibraryUi, id: String, padding: PaddingValues) {
    val snapshot by ui.vm.lib.library.collectAsStateWithLifecycle()
    val musicSpaces = ui.vm.musicSpaceIds().toSet()
    val read by rememberBrowsed<HomeShelves?>(ui.browse, "mix" to snapshot.collections, null) { HomeShelves.read(it, snapshot.collections, HomeKind.ALL, System.currentTimeMillis(), musicSpaces) }
    val shelves = read ?: return
    val mix = shelves.listening.firstOrNull { it.mix.id == id }
    if (mix == null) {
        Column(Modifier.fillMaxSize()) { DetailHeader(ui, "Mix", null); EmptyState(art = EmptyArt.COLLECTION, title = "This mix is empty now", body = "Mixes follow what you play.") }
        return
    }
    SongsDetail(ui, mix.mix.title, mix.songs, padding, empty = mix.mix.blurb)
}
