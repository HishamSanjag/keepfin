package app.keepfin.ui.library

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.CollectionKind
import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.SpaceLogic
import app.keepfin.core.layout.CardKind
import app.keepfin.ui.media.OwnChoice
import app.keepfin.ui.media.SectionHead
import app.keepfin.ui.media.SectionSpec
import app.keepfin.ui.media.cardKindOf

private const val OWN_LIMIT = 12

private fun smartId(kind: LibraryViews.Smart) = kind.name.lowercase().replace('_', '-')

/** Everything of the person's own that can be a section of Home or the Library. */
@Composable
fun rememberOwnChoices(ui: LibraryUi): List<OwnChoice> {
    val snapshot by ui.vm.lib.library.collectAsStateWithLifecycle()
    val settings by ui.vm.engine.settings.collectAsStateWithLifecycle()
    return remember(snapshot.collections, settings.library.spaces) {
        val spaces = SpaceLogic.withDefaults(settings.library.spaces)
        snapshot.collections.filter { it.kind == CollectionKind.OWN }.map { OwnChoice("playlist:${it.id}", it.name, "Playlists") } +
            snapshot.collections.filter { it.kind != CollectionKind.OWN }.map { OwnChoice("collection:${it.id}", it.name, "Downloaded") } +
            spaces.map { OwnChoice("space:${it.id}", it.name, "Spaces") } +
            LibraryViews.Smart.entries.map { OwnChoice("smart:${smartId(it)}", it.label, "Smart") }
    }
}

/** A section made from something of the person's own; null when what it showed is gone. */
@Composable
internal fun ownSection(ui: LibraryUi, id: String): SectionSpec? {
    val snapshot by ui.vm.lib.library.collectAsStateWithLifecycle()
    val settings by ui.vm.engine.settings.collectAsStateWithLifecycle()
    val kind = id.substringBefore(':')
    val name = id.substringAfter(':')
    val collection = snapshot.collections.firstOrNull { (kind == "playlist" || kind == "collection") && it.id == name }
    val space = SpaceLogic.withDefaults(settings.library.spaces).firstOrNull { kind == "space" && it.id == name }
    val smart = LibraryViews.Smart.entries.firstOrNull { kind == "smart" && smartId(it) == name }
    val title = collection?.name ?: space?.name ?: smart?.label ?: return null
    val music = remember(settings.library.spaces) { ui.vm.musicSpaceIds() }
    val query = remember(id, music, space?.smart, space?.rules) {
        when {
            space != null -> if (space.smart) ItemQuery(smart = space.rules) else ItemQuery(spaces = listOf(space.id), order = ItemOrder.ADDED)
            smart != null -> smartQuery(smart, if (smart == LibraryViews.Smart.FAVORITES) emptyList() else music)
            else -> ItemQuery(ids = emptySet())
        }
    }
    val members = remember(collection?.itemIds) { collection?.itemIds?.distinct()?.take(OWN_LIMIT).orEmpty() }
    val held by rememberByIds(ui.browse, members)
    val top by rememberTop(ui.browse, query, if (collection == null) OWN_LIMIT else 0)
    val items = if (collection != null) held else top
    val to = seeAllOf(app.keepfin.core.layout.Page.Home, id, collection?.space.orEmpty())
    return SectionSpec(
        id, title, items.firstOrNull()?.let(::cardKindOf) ?: CardKind.Square,
        items.map { item -> itemEntry(item, ui) { ui.vm.play(items, items.indexOf(item)) } },
        SectionHead(to?.let { { ui.vm.goTo(it) } }, seeAllTag = "see-all-$id"),
    )
}
