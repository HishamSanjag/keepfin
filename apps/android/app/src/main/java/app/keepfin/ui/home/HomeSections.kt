package app.keepfin.ui.home

import app.keepfin.ui.theme.Studio
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import app.keepfin.Job
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.key
import app.keepfin.core.layout.Page
import app.keepfin.ui.media.Entry
import app.keepfin.ui.media.SectionSpec
import app.keepfin.ui.library.itemEntry
import app.keepfin.ui.library.musicVideoEntry
import app.keepfin.ui.library.seeAllOf
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.core.home.ReleaseCard
import app.keepfin.core.layout.CardKind
import app.keepfin.core.spaces.MusicVideoRows
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.library.ArtTile
import app.keepfin.ui.library.LibrarySheet
import app.keepfin.ui.library.LibraryUi
import app.keepfin.ui.library.MusicVideoEntry
import app.keepfin.ui.library.artModel
import app.keepfin.ui.library.collectionRoute
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.MediaCard
import app.keepfin.ui.media.SectionHead
import app.keepfin.ui.media.cardKindOf

/** Everything Home's sections draw, read once per frame by [HomeTab]. */
internal class HomeContent(
    val vm: StudioViewModel,
    val ui: LibraryUi,
    val kind: HomeKind,
    val shelves: HomeShelves,
    val active: List<Job>,
    val activeCount: Int,
    val musicVideos: List<MusicVideoEntry>,
    val releaseCard: ReleaseCard?,
    val explainMixes: Boolean,
)

private const val ROW_LIMIT = 12

/** One of Home's sections by its id: its name, what it holds and where See all leads. Null for an id Home does not know. */
internal fun homeSection(c: HomeContent, id: String): SectionSpec? {
    val recentVideos = c.shelves.recent.filter { it.kind == LibraryItemKind.VIDEO }
    val recentPhotos = c.shelves.recent.filter { it.kind == LibraryItemKind.IMAGE }
    fun head(shown: Boolean, label: String = "See all", modifier: Modifier = Modifier.testTag(UiTags.homeRow(id))) =
        SectionHead(seeAllOf(Page.Home, id)?.takeIf { shown }?.let { to -> { c.vm.goTo(to) } }, label, "see-all-$id", modifier = modifier)
    fun items(title: String, all: List<LibraryItem>, overlay: ((LibraryItem) -> (@Composable BoxScope.() -> Unit))? = null): SectionSpec {
        val shown = all.take(ROW_LIMIT)
        return SectionSpec(
            id, title, shown.firstOrNull()?.let(::cardKindOf) ?: CardKind.Square,
            shown.map { item -> itemEntry(item, c.ui, overlay?.invoke(item)) { c.vm.play(all, all.indexOf(item)) } },
            head(shown.isNotEmpty()),
        )
    }
    return when (id) {
        "downloading" -> SectionSpec(
            id, "Downloading now",
            head = head(true, if (c.activeCount > c.active.size) "All downloads (${c.activeCount})" else "All downloads"),
            whole = if (c.active.isEmpty()) null else ({ Column { c.active.forEach { job -> key(job.id) { DownloadingRow(job) { c.vm.openFromNotification("Downloads", job.id) } } } } }),
        )
        "jump-back-in" -> SectionSpec(id, "Jump back in", CardKind.Tile, c.shelves.quick.map { quickEntry(it, c.ui, c.vm) }, SectionHead(modifier = Modifier.testTag(UiTags.HOME_GRID)))
        "continue" -> items("Continue watching", c.shelves.resume) { item -> { RemoveFromContinue(item, c.vm) } }
        "mixes" -> mixesSection(c.vm, c.shelves.listening, c.explainMixes)
        "new-releases" -> SectionSpec(
            id, "New from artists you follow",
            whole = c.releaseCard?.takeIf { c.kind == HomeKind.ALL || c.kind == HomeKind.MUSIC }?.let { card -> { NewReleasesCard(c.vm, card) } },
        )
        "added-videos" -> items("New videos", recentVideos)
        "added-music" -> items("New music", c.shelves.recentMusic)
        "music-videos" -> SectionSpec(
            id, MusicVideoRows.SHELF, CardKind.Square, c.musicVideos.take(ROW_LIMIT).map { musicVideoEntry(it, c.ui) },
            head(true, modifier = Modifier.testTag(UiTags.MUSIC_VIDEO_SHELF)),
        )
        "photos" -> items("New photos", recentPhotos)
        else -> null
    }
}

/** A tile of "Jump back in": a video resumes, a song plays, a collection opens. */
private fun quickEntry(tile: QuickTile, ui: LibraryUi, vm: StudioViewModel): Entry {
    val title: String
    val model: Any?
    val seed: String
    val kind: LibraryItemKind
    val actions: CardActions
    when (tile) {
        is QuickTile.Item -> {
            title = tile.item.title; model = tile.item.artModel(); seed = tile.item.album ?: tile.item.title; kind = tile.item.kind
            actions = CardActions(
                { vm.play(listOf(tile.item), 0) }, if (tile.item.kind == LibraryItemKind.IMAGE) "View" else "Play",
                { ui.sheet(LibrarySheet.Actions(tile.item)) }, "More actions",
            )
        }
        is QuickTile.Collection -> {
            title = tile.collection.name; model = tile.cover?.artModel(); seed = tile.collection.name; kind = LibraryItemKind.AUDIO
            actions = CardActions({ vm.openLibraryDeep(collectionRoute(tile.collection)) }, "Open")
        }
    }
    return Entry(
        key = tile.key, title = title, line = null, onClick = actions.onClick, onLongClick = actions.onLongClick, tag = "home-quick-${tile.key}",
        art = { ArtTile(model, seed, kind, it, iconSize = 22.dp) },
    ) { MediaCard(CardKind.Tile, title, null, actions, Modifier.testTag("home-quick-${tile.key}")) { ArtTile(model, seed, kind, Modifier.fillMaxSize(), iconSize = 22.dp) } }
}

/** The cross on a Continue watching card: takes it off the row (a 48 dp target drawn as a small circle in the corner). */
@Composable
private fun BoxScope.RemoveFromContinue(item: LibraryItem, vm: StudioViewModel) {
    IconButton(onClick = { vm.removeFromContinue(item) }, modifier = Modifier.align(Alignment.TopEnd).testTag("continue-remove-${item.id}")) {
        Box(Modifier.size(28.dp).clip(CircleShape).background(Studio.media.shade.copy(alpha = .55f)), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Close, contentDescription = "Remove ${item.title} from Continue watching", tint = Studio.media.text, modifier = Modifier.size(18.dp))
        }
    }
}
