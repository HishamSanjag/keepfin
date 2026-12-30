package app.keepfin.core.layout

import app.keepfin.core.json.JsonArray
import app.keepfin.core.json.JsonBool
import app.keepfin.core.json.JsonString
import app.keepfin.core.json.JsonValue
import app.keepfin.core.json.jsonQuote
import app.keepfin.core.layout.LayoutJson.field
import app.keepfin.core.layout.LayoutJson.str

/**
 * One page as the person has it: its sections, how it lists its items, and whether it is [locked]. A locked page cannot be changed by
 * accident: nothing on it moves, hides or takes another shape until it is unlocked. Every page starts locked and finished.
 */
data class PageState(val page: Page, val phone: Boolean, val locked: Boolean, val layout: PageLayout, val list: ListPrefs?) {
    val isDefault: Boolean get() = copy(locked = true) == Pages.defaults(page, phone)
}

object Pages {
    fun defaults(page: Page, phone: Boolean): PageState = PageState(page, phone, true, PageLayouts.defaults(page), Lists.defaults(page, phone))

    /** The saved text of a page made whole; nothing, or nothing readable, gives the default. */
    fun read(page: Page, phone: Boolean, text: String?): PageState = stateOf(page, phone, LayoutJson.read(text))

    internal fun stateOf(page: Page, phone: Boolean, value: JsonValue?): PageState {
        val list = value.field("list")
        val base = Lists.defaults(page, phone)
        val saved = if (list == null || base == null) null else ListPrefs(
            style = ListStyle.of(list.field("style").str()) ?: base.style,
            size = ItemSize.of(list.field("size").str()),
            sort = SortKey.of(list.field("sort").str()) ?: base.sort,
            reverse = (list.field("reverse") as? JsonBool)?.value ?: false,
            columns = (list.field("columns") as? JsonArray)?.items?.mapNotNull { Column.of((it as? JsonString)?.value) } ?: base.columns,
            header = HeaderStyle.of(list.field("header").str()) ?: base.header,
        )
        return PageState(page, phone, (value.field("locked") as? JsonBool)?.value ?: true, LayoutJson.layoutOf(page, value), Lists.normalize(page, phone, saved))
    }

    fun write(state: PageState): String = buildString {
        append("{\"page\":").append(jsonQuote(state.page.wire)).append(",\"locked\":").append(state.locked)
        if (state.layout.sections.isNotEmpty()) append(',').append(LayoutJson.writeSections(state.layout))
        state.list?.let { append(",\"list\":").append(write(it)) }
        append('}')
    }

    private fun write(list: ListPrefs): String =
        "{\"style\":${jsonQuote(list.style.wire)},\"size\":${jsonQuote(list.size.wire)},\"sort\":${jsonQuote(list.sort.wire)},\"reverse\":${list.reverse}," +
            "\"columns\":[${list.columns.joinToString(",") { jsonQuote(it.wire) }}],\"header\":${jsonQuote(list.header.wire)}}"

    /** Everything about the page back to its default; the lock stays as it is. */
    fun reset(state: PageState): PageState = defaults(state.page, state.phone).copy(locked = state.locked)
}

/** A finished way to arrange the whole app, to start from. */
enum class Look(val wire: String, val label: String, val summary: String) {
    Standard("standard", "Standard", "Videos, music and photos in equal parts"),
    Music("music", "Music first", "Songs, albums and mixes come first"),
    Video("video", "Video first", "Big video cards and what you were watching"),
    Compact("compact", "Compact", "Lists instead of cards, more on every page");

    companion object {
        fun of(wire: String?): Look? = entries.firstOrNull { it.wire == wire }
    }
}

object Looks {
    private fun PageLayout.first(vararg ids: String): PageLayout {
        val top = ids.mapNotNull { id -> sections.firstOrNull { it.id == id } }
        return copy(sections = top + (sections - top.toSet()))
    }
    private fun PageLayout.styled(style: SectionStyle, size: ItemSize = ItemSize.Medium, vararg ids: String): PageLayout =
        ids.fold(this) { layout, id -> PageLayouts.setSize(PageLayouts.setStyle(layout, id, style), id, size) }
    private fun PageLayout.everyCard(style: SectionStyle): PageLayout = sections.fold(this) { layout, s -> PageLayouts.setStyle(layout, s.id, style) }

    /** Every page as [look] has it, locked. */
    fun pages(look: Look, phone: Boolean): List<PageState> = Page.entries.map { page ->
        val base = Pages.defaults(page, phone)
        fun list(style: ListStyle, size: ItemSize = ItemSize.Medium) = base.copy(list = Lists.normalize(page, phone, base.list?.copy(style = style, size = size)))
        when (look) {
            Look.Standard -> base
            Look.Music -> when (page) {
                Page.Home -> base.copy(layout = base.layout.first("jump-back-in", "downloading", "mixes", "added-music", "new-releases").styled(SectionStyle.List, ItemSize.Medium, "added-music"))
                Page.Library -> base.copy(layout = base.layout.first("playlists", "albums", "artists"))
                else -> base
            }
            Look.Video -> when (page) {
                Page.Home -> base.copy(layout = base.layout.first("continue", "downloading", "added-videos", "music-videos", "jump-back-in").styled(SectionStyle.Grid, ItemSize.Large, "added-videos"))
                Page.Library -> base.copy(layout = base.layout.first("spaces", "videos", "photos", "collections"))
                Page.Videos, Page.Files -> list(ListStyle.Grid, ItemSize.Large)
                else -> base
            }
            Look.Compact -> when (page) {
                Page.Home, Page.Library -> base.copy(layout = base.layout.everyCard(SectionStyle.List))
                Page.Search -> base.copy(layout = base.layout.everyCard(SectionStyle.Compact))
                Page.Songs, Page.Album, Page.Playlist, Page.Artist -> list(ListStyle.Compact)
                Page.Photos -> list(ListStyle.Grid, ItemSize.Small)
                Page.Videos, Page.Files -> list(if (phone) ListStyle.List else ListStyle.Table, ItemSize.Small)
                else -> list(ListStyle.List, ItemSize.Small)
            }
        }
    }

    /** The look the pages match, or null when something was changed by hand. */
    fun of(pages: List<PageState>, phone: Boolean): Look? = Look.entries.firstOrNull { look -> pages(look, phone).toSet() == pages.map { it.copy(locked = true) }.toSet() }
}

/**
 * A whole look as one line of text, to keep, send or paste: the theme, the card size and every page that is not the default. Sections
 * made from the person's own playlists and spaces are left out: they mean nothing to anybody else.
 */
object LookCode {
    private const val MARK = "KF1-"
    private const val LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    /** [theme] and [cards] are the saved text of those settings. */
    fun write(theme: String, cards: String, pages: List<PageState>): String {
        val changed = pages.map { state -> state.copy(locked = true, layout = state.layout.copy(sections = state.layout.sections.filter { !PageLayouts.isOwn(it.id) })) }.filter { !it.isDefault }
        return MARK + encode("{\"theme\":$theme,\"cards\":$cards,\"pages\":[${changed.joinToString(",") { Pages.write(it) }}]}")
    }

    /** The pieces of a code: the theme's and the cards' text, and every page (the default where the code says nothing). Null when it is not a code. */
    class Parts(val theme: String, val cards: String, val pages: List<PageState>)

    fun read(code: String?, phone: Boolean): Parts? {
        val body = code?.filter { it > ' ' }?.takeIf { it.startsWith(MARK) } ?: return null
        val value = LayoutJson.read(decode(body.drop(MARK.length)) ?: return null) ?: return null
        val pages = (value.field("pages") as? JsonArray)?.items.orEmpty()
        val byPage = pages.mapNotNull { item -> Page.of(item.field("page").str())?.let { it to item } }.toMap()
        return Parts(LayoutJson.text(value.field("theme")), LayoutJson.text(value.field("cards")), Page.entries.map { Pages.stateOf(it, phone, byPage[it]) })
    }

    private fun encode(text: String): String = buildString {
        val bytes = text.encodeToByteArray()
        for (at in bytes.indices step 3) {
            val left = bytes.size - at
            val bits = (0..2).fold(0) { sum, i -> (sum shl 8) or (if (i < left) bytes[at + i].toInt() and 255 else 0) }
            for (i in 0..minOf(3, left)) append(LETTERS[(bits shr (18 - 6 * i)) and 63])
        }
    }

    private fun decode(text: String): String? {
        val digits = text.map { LETTERS.indexOf(it) }
        if (digits.any { it < 0 } || digits.size % 4 == 1) return null
        val out = ArrayList<Byte>(text.length)
        for (group in digits.chunked(4)) {
            val bits = (0..3).fold(0) { sum, i -> (sum shl 6) or (group.getOrNull(i) ?: 0) }
            for (i in 0 until group.size - 1) out.add((bits shr (16 - 8 * i)).toByte())
        }
        return runCatching { out.toByteArray().decodeToString(throwOnInvalidSequence = true) }.getOrNull()
    }
}
