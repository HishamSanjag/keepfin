package app.keepfin.core.layout

import app.keepfin.core.music.round2
import kotlin.math.floor

// How media cards are sized and how Home and Library are arranged, decided once for both apps (dev-docs/plans/MEDIA-SURFACES.md).

/** The shapes a media card takes; each has its own size rule. A photo's size is its row height, every other kind's is its width. */
enum class CardKind(val wire: String) {
    Video("video"), Square("square"), Round("round"), Mix("mix"), Photo("photo"), Tile("tile");

    companion object {
        fun of(wire: String?): CardKind? = entries.firstOrNull { it.wire == wire }
    }
}

/** What shows under a card. */
enum class CardText(val wire: String) {
    Full("full"), Title("title"), None("none");

    companion object {
        fun of(wire: String?): CardText = entries.firstOrNull { it.wire == wire } ?: Full
    }
}

/** How a section shows its items: one sideways row, a wrapping grid, rows with pictures, rows of words, or small tiles. */
enum class SectionStyle(val wire: String, val label: String) {
    Row("row", "Shelf"), Grid("grid", "Grid"), List("list", "List"), Compact("compact", "Compact"), Tiles("tiles", "Tiles");

    companion object {
        fun of(wire: String?): SectionStyle? = entries.firstOrNull { it.wire == wire }
    }
}

/** Small, medium or large: the items of one section or one list, on top of the person's Card size. */
enum class ItemSize(val wire: String, val factor: Double) {
    Small("s", 0.85), Medium("m", 1.0), Large("l", 1.2);

    companion object {
        fun of(wire: String?): ItemSize = entries.firstOrNull { it.wire == wire } ?: Medium
    }
}

/** Every page with a layout of its own. A kind of page has one layout: all albums look alike. */
enum class Page(val wire: String, val label: String) {
    Home("home", "Home"), Library("library", "Library"), Search("search", "Search"),
    Songs("songs", "Songs"), Albums("albums", "Albums"), Artists("artists", "Artists"), Videos("videos", "Videos"), Photos("photos", "Photos"),
    Playlists("playlists", "Playlists"), Space("space", "Spaces"), Files("files", "Files in a space"),
    Album("album", "An album"), Artist("artist", "An artist"), Playlist("playlist", "A playlist"), Downloads("downloads", "Finished downloads");

    companion object {
        fun of(wire: String?): Page? = entries.firstOrNull { it.wire == wire }
    }
}

data class CardPrefs(val scale: Double = 1.0, val text: CardText = CardText.Full)

data class SectionPref(val id: String, val visible: Boolean, val style: SectionStyle, val size: ItemSize = ItemSize.Medium)

data class PageLayout(val page: Page, val sections: List<SectionPref>)

object CardSizes {
    const val MIN_SCALE = 0.8
    const val MAX_SCALE = 1.25
    /** Below this page width (px on Windows, dp on Android) cards keep their compact size: phones. */
    const val COMPACT_BELOW = 600.0
    private const val GROWTH_FROM = 640.0

    private class Rule(val floor: Double, val ceiling: Double, val slope: Double, val compact: Double)

    private val rules = mapOf(
        CardKind.Video to Rule(208.0, 256.0, 0.06, 200.0),
        CardKind.Square to Rule(148.0, 184.0, 0.045, 132.0),
        CardKind.Round to Rule(124.0, 152.0, 0.035, 112.0),
        CardKind.Mix to Rule(168.0, 208.0, 0.05, 148.0),
        CardKind.Photo to Rule(132.0, 164.0, 0.04, 120.0),
        CardKind.Tile to Rule(236.0, 300.0, 0.08, 156.0),
    )

    fun clampScale(scale: Double): Double = if (scale.isNaN()) 1.0 else scale.coerceIn(MIN_SCALE, MAX_SCALE)

    /**
     * A card's size on a page [pageWidth] wide: compact on a phone; otherwise it grows gently with the page up to a ceiling,
     * so a wider page mostly shows more cards and nothing ever jumps. [scale] is the person's Card size, [size] that of one section or list.
     */
    fun size(kind: CardKind, pageWidth: Double, scale: Double, size: ItemSize = ItemSize.Medium): Double {
        val rule = rules.getValue(kind)
        val base = if (pageWidth < COMPACT_BELOW) rule.compact else (rule.floor + (pageWidth - GROWTH_FROM) * rule.slope).coerceIn(rule.floor, rule.ceiling)
        return round2(base * clampScale(scale) * size.factor)
    }

    /** How many cards stand beside each other, and how wide each is. */
    data class Fit(val columns: Int, val width: Double)

    /**
     * Cards about [card] wide with [gap] between them, on a page [pageWidth] wide: each gives or takes at most a twentieth, so a row
     * ends at the page's edge instead of leaving room for almost one more, and a card never changes noticeably while a window is resized.
     */
    fun fit(pageWidth: Double, card: Double, gap: Double): Fit {
        if (card <= 0 || pageWidth <= 0) return Fit(1, maxOf(0.0, card))
        val columns = maxOf(1, floor((pageWidth + gap) / (card * (1 - GIVE) + gap)).toInt())
        val filling = (pageWidth - gap * (columns - 1)) / columns
        return Fit(columns, floor(minOf(filling, card * (1 + GIVE)) * 100) / 100)
    }
    private const val GIVE = 0.05
}

private val CARDS = listOf(SectionStyle.Row, SectionStyle.Grid, SectionStyle.List, SectionStyle.Compact)
private val TILES = listOf(SectionStyle.Tiles, SectionStyle.Row, SectionStyle.Grid, SectionStyle.List)
private val PLACES = listOf(SectionStyle.Tiles, SectionStyle.List)
private val FIXED = emptyList<SectionStyle>()

/** One section a page can hold, in its default place, and the [styles] it can take (none: it is always shown one way). */
private class SectionDef(val id: String, val style: SectionStyle, val styles: List<SectionStyle> = CARDS, val visible: Boolean = true)

object PageLayouts {
    private val home = listOf(
        SectionDef("downloading", SectionStyle.List, FIXED),
        SectionDef("jump-back-in", SectionStyle.Tiles, TILES),
        SectionDef("continue", SectionStyle.Row),
        SectionDef("mixes", SectionStyle.Row),
        SectionDef("new-releases", SectionStyle.List, FIXED),
        SectionDef("added-videos", SectionStyle.Row),
        SectionDef("added-music", SectionStyle.Row),
        SectionDef("music-videos", SectionStyle.Row),
        SectionDef("photos", SectionStyle.Row),
    )
    private val library = listOf(
        SectionDef("spaces", SectionStyle.Tiles, PLACES),
        SectionDef("playlists", SectionStyle.Row),
        SectionDef("albums", SectionStyle.Row),
        SectionDef("artists", SectionStyle.Row),
        SectionDef("videos", SectionStyle.Row),
        SectionDef("photos", SectionStyle.Row),
        SectionDef("collections", SectionStyle.Row),
    )
    private val artist = listOf(
        SectionDef("top-songs", SectionStyle.List, listOf(SectionStyle.List, SectionStyle.Compact)),
        SectionDef("albums", SectionStyle.Row),
        SectionDef("videos", SectionStyle.Row),
        SectionDef("songs", SectionStyle.List, FIXED),
    )
    private val search = listOf(
        SectionDef("songs", SectionStyle.List, listOf(SectionStyle.List, SectionStyle.Compact)),
        SectionDef("artists", SectionStyle.Row),
        SectionDef("albums", SectionStyle.Row),
        SectionDef("videos", SectionStyle.Row),
        SectionDef("playlists", SectionStyle.Row),
        SectionDef("photos", SectionStyle.Row),
    )

    private fun defs(page: Page) = when (page) {
        Page.Home -> home
        Page.Library -> library
        Page.Artist -> artist
        Page.Search -> search
        else -> emptyList()
    }

    /** A section the person made on Home or Library from something of their own: `playlist:<id>`, `space:<id>`, `artist:<key>`... */
    fun isOwn(id: String): Boolean = OWN.any { id.startsWith(it) && id.length > it.length }
    private val OWN = listOf("playlist:", "space:", "artist:", "album:", "collection:", "smart:")
    private fun takesOwn(page: Page) = page == Page.Home || page == Page.Library

    /** The ways a section can show, its own first; one entry or none means there is nothing to choose. */
    fun styles(page: Page, id: String): List<SectionStyle> = defs(page).firstOrNull { it.id == id }?.styles ?: if (takesOwn(page) && isOwn(id)) CARDS else FIXED

    fun defaults(page: Page): PageLayout = PageLayout(page, defs(page).map { SectionPref(it.id, it.visible, it.style) })

    fun canStyle(page: Page, id: String): Boolean = styles(page, id).size > 1

    /**
     * A saved layout made whole: the saved order kept, unknown and repeated sections dropped, fixed styles restored, and a
     * section this version added put back in its default place (after the nearest section that comes before it by default).
     */
    fun normalize(page: Page, saved: List<SectionPref>?): PageLayout {
        val defs = defs(page)
        val byId = defs.associateBy { it.id }
        val seen = mutableSetOf<String>()
        val kept = saved.orEmpty().mapNotNull { pref ->
            val def = byId[pref.id]
            if (def == null && !(takesOwn(page) && isOwn(pref.id))) return@mapNotNull null
            if (!seen.add(pref.id)) return@mapNotNull null
            if (pref.style in styles(page, pref.id)) pref else pref.copy(style = def?.style ?: SectionStyle.Row)
        }.toMutableList()
        defs.forEachIndexed { index, def ->
            if (def.id in seen) return@forEachIndexed
            val before = defs.subList(0, index).map { it.id }
            val at = kept.indexOfLast { it.id in before } + 1
            kept.add(at, SectionPref(def.id, def.visible, def.style))
            seen.add(def.id)
        }
        return PageLayout(page, kept)
    }

    fun toggle(layout: PageLayout, id: String): PageLayout =
        layout.copy(sections = layout.sections.map { if (it.id == id) it.copy(visible = !it.visible) else it })

    fun setStyle(layout: PageLayout, id: String, style: SectionStyle): PageLayout =
        if (style !in styles(layout.page, id)) layout else layout.copy(sections = layout.sections.map { if (it.id == id) it.copy(style = style) else it })

    fun setSize(layout: PageLayout, id: String, size: ItemSize): PageLayout =
        layout.copy(sections = layout.sections.map { if (it.id == id) it.copy(size = size) else it })

    /** Adds a section made from something of the person's own, at the top; one that is there already is shown again. */
    fun add(layout: PageLayout, id: String): PageLayout = when {
        !takesOwn(layout.page) || !isOwn(id) -> layout
        layout.sections.any { it.id == id } -> layout.copy(sections = layout.sections.map { if (it.id == id) it.copy(visible = true) else it })
        layout.sections.count { isOwn(it.id) } >= MAX_OWN -> layout
        else -> layout.copy(sections = listOf(SectionPref(id, true, SectionStyle.Row)) + layout.sections)
    }

    /** Takes a section the person added away again; the built-in ones can only be hidden. */
    fun remove(layout: PageLayout, id: String): PageLayout = if (isOwn(id)) layout.copy(sections = layout.sections.filter { it.id != id }) else layout

    /** So the saved text of a page stays small enough to travel with the account. */
    const val MAX_OWN = 12

    /** [id] dropped before or after [target]. */
    fun move(layout: PageLayout, id: String, target: String, after: Boolean): PageLayout {
        val moving = layout.sections.firstOrNull { it.id == id } ?: return layout
        if (id == target) return layout
        val rest = layout.sections.filter { it.id != id }.toMutableList()
        val at = rest.indexOfFirst { it.id == target }
        if (at < 0) return layout
        rest.add(if (after) at + 1 else at, moving)
        return layout.copy(sections = rest)
    }

    /** [id] one place earlier (-1) or later (1). */
    fun step(layout: PageLayout, id: String, delta: Int): PageLayout {
        val at = layout.sections.indexOfFirst { it.id == id }
        val to = at + delta
        if (at < 0 || to < 0 || to >= layout.sections.size) return layout
        val next = layout.sections.toMutableList()
        next[at] = layout.sections[to]
        next[to] = layout.sections[at]
        return layout.copy(sections = next)
    }
}
