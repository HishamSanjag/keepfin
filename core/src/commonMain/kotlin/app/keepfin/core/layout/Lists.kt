package app.keepfin.core.layout

// How the items of a page are listed: their shape, size, order and columns, the same choices on both apps. Every page has a finished
// default; a person changes only what they want to, and what they never touched follows the app's own default.

enum class ListStyle(val wire: String, val label: String) {
    Grid("grid", "Grid"), List("list", "List"), Compact("compact", "Compact"), Table("table", "Table");

    companion object {
        fun of(wire: String?): ListStyle? = entries.firstOrNull { it.wire == wire }
    }
}

/** A table's columns beside the title, which is always there. [least] is the narrowest useful width, [share] how the spare width is split. */
enum class Column(val wire: String, val label: String, val least: Int, val share: Double) {
    Artist("artist", "Artist", 120, 2.0), Album("album", "Album", 130, 2.0), Channel("channel", "Channel", 130, 2.0),
    Added("added", "Added", 104, 0.0), Plays("plays", "Plays", 56, 0.0), Quality("quality", "Quality", 88, 0.0), Year("year", "Year", 52, 0.0),
    Genre("genre", "Genre", 96, 1.0), Source("source", "Source", 96, 1.0), Size("size", "Size", 76, 0.0), Length("length", "Length", 64, 0.0);

    companion object {
        fun of(wire: String?): Column? = entries.firstOrNull { it.wire == wire }
    }
}

enum class SortKey(val wire: String, val label: String) {
    Order("order", "Its own order"), Added("added", "Recently added"), Title("title", "Title A–Z"), Artist("artist", "Artist A–Z"), Album("album", "Album"),
    Year("year", "Newest release"), Count("count", "Most items"), Duration("duration", "Longest first"), Size("size", "Largest first"), Plays("plays", "Most played");

    companion object {
        fun of(wire: String?): SortKey? = entries.firstOrNull { it.wire == wire }
    }
}

/** The top of an album, artist, playlist or collection: a wide band, a column beside the list, or one small line. */
enum class HeaderStyle(val wire: String, val label: String) {
    Banner("banner", "Banner"), Side("side", "Beside the list"), Slim("slim", "Small");

    companion object {
        fun of(wire: String?): HeaderStyle? = entries.firstOrNull { it.wire == wire }
    }
}

data class ListPrefs(
    val style: ListStyle,
    val size: ItemSize = ItemSize.Medium,
    val sort: SortKey = SortKey.Order,
    val reverse: Boolean = false,
    val columns: List<Column> = emptyList(),
    val header: HeaderStyle = HeaderStyle.Banner,
)

object Lists {
    private class Rule(
        val styles: List<ListStyle>,
        val sorts: List<SortKey>,
        /** Every column the page can show, in the order they are offered; [shown] are on from the start. */
        val columns: List<Column> = emptyList(),
        val shown: List<Column> = emptyList(),
        val headers: List<HeaderStyle> = emptyList(),
        val header: HeaderStyle = HeaderStyle.Slim,
    )

    private val songs = listOf(Column.Artist, Column.Album, Column.Added, Column.Plays, Column.Quality, Column.Year, Column.Genre, Column.Size, Column.Length)
    private val files = listOf(Column.Channel, Column.Added, Column.Quality, Column.Plays, Column.Source, Column.Size, Column.Length)
    private val heads = HeaderStyle.entries.toList()
    private val rules = mapOf(
        Page.Songs to Rule(listOf(ListStyle.Table, ListStyle.List, ListStyle.Compact, ListStyle.Grid),
            listOf(SortKey.Title, SortKey.Added, SortKey.Artist, SortKey.Album, SortKey.Duration, SortKey.Plays, SortKey.Size), songs, listOf(Column.Album, Column.Added, Column.Plays, Column.Length)),
        Page.Albums to Rule(listOf(ListStyle.Grid, ListStyle.List, ListStyle.Compact), listOf(SortKey.Title, SortKey.Artist, SortKey.Year, SortKey.Added)),
        Page.Artists to Rule(listOf(ListStyle.Grid, ListStyle.List, ListStyle.Compact), listOf(SortKey.Title, SortKey.Count, SortKey.Added)),
        Page.Videos to Rule(listOf(ListStyle.Grid, ListStyle.List, ListStyle.Table, ListStyle.Compact),
            listOf(SortKey.Added, SortKey.Title, SortKey.Duration, SortKey.Size, SortKey.Plays), files, listOf(Column.Channel, Column.Added, Column.Quality, Column.Size, Column.Length)),
        Page.Photos to Rule(listOf(ListStyle.Grid, ListStyle.List), listOf(SortKey.Added, SortKey.Title, SortKey.Size)),
        Page.Playlists to Rule(listOf(ListStyle.Grid, ListStyle.List, ListStyle.Compact), listOf(SortKey.Title, SortKey.Added, SortKey.Count)),
        Page.Space to Rule(listOf(ListStyle.List, ListStyle.Grid, ListStyle.Compact), listOf(SortKey.Order, SortKey.Title, SortKey.Count)),
        Page.Files to Rule(listOf(ListStyle.Grid, ListStyle.List, ListStyle.Table, ListStyle.Compact),
            listOf(SortKey.Added, SortKey.Title, SortKey.Duration, SortKey.Size, SortKey.Plays), files, listOf(Column.Added, Column.Quality, Column.Size, Column.Length)),
        Page.Album to Rule(listOf(ListStyle.Table, ListStyle.Compact), listOf(SortKey.Order), songs - Column.Album, listOf(Column.Plays, Column.Length), heads, HeaderStyle.Banner),
        Page.Playlist to Rule(listOf(ListStyle.Table, ListStyle.List, ListStyle.Compact),
            listOf(SortKey.Order, SortKey.Title, SortKey.Artist, SortKey.Album, SortKey.Added, SortKey.Duration, SortKey.Plays), songs, listOf(Column.Album, Column.Added, Column.Length), heads, HeaderStyle.Banner),
        Page.Artist to Rule(listOf(ListStyle.Table, ListStyle.List, ListStyle.Compact), listOf(SortKey.Plays, SortKey.Title, SortKey.Album, SortKey.Added), songs - Column.Artist,
            listOf(Column.Album, Column.Plays, Column.Length), heads, HeaderStyle.Banner),
        Page.Downloads to Rule(listOf(ListStyle.List, ListStyle.Grid, ListStyle.Compact), listOf(SortKey.Added, SortKey.Title, SortKey.Size)),
    )

    /** A phone has no room for columns, so it has no table; its first style is the default there. */
    fun styles(page: Page, phone: Boolean): List<ListStyle> {
        val all = rules[page]?.styles.orEmpty()
        return if (!phone) all else all.map { if (it == ListStyle.Table) ListStyle.List else it }.distinct()
    }

    fun sorts(page: Page): List<SortKey> = rules[page]?.sorts.orEmpty()
    fun columns(page: Page): List<Column> = rules[page]?.columns.orEmpty()
    fun headers(page: Page): List<HeaderStyle> = rules[page]?.headers.orEmpty()

    /** Null for a page that lists nothing of its own (Home, Library, Search show sections). */
    fun defaults(page: Page, phone: Boolean): ListPrefs? {
        val rule = rules[page] ?: return null
        return ListPrefs(styles(page, phone).first(), ItemSize.Medium, rule.sorts.first(), false, rule.shown, rule.header)
    }

    /** What was saved, with every choice this page does not have put back to its default. */
    fun normalize(page: Page, phone: Boolean, saved: ListPrefs?): ListPrefs? {
        val base = defaults(page, phone) ?: return null
        if (saved == null) return base
        return ListPrefs(
            style = saved.style.takeIf { it in styles(page, phone) } ?: base.style,
            size = saved.size,
            sort = saved.sort.takeIf { it in sorts(page) } ?: base.sort,
            reverse = saved.reverse,
            columns = saved.columns.filter { it in columns(page) }.distinct(),
            header = saved.header.takeIf { it in headers(page) } ?: base.header,
        )
    }

    /** Which columns fit in [width] beside a title of at least [title], with [gap] before each; the ones added last give way first, and the length stays to the end. */
    fun fitting(columns: List<Column>, width: Double, title: Double = 200.0, gap: Double = 12.0): List<Column> {
        var room = width - title
        val order = columns.sortedBy { if (it == Column.Length) -1 else columns.indexOf(it) }
        val shown = order.takeWhile { column -> room -= column.least + gap; room >= 0 }
        return columns.filter { it in shown }
    }

    /** Puts [column] on or off; one that comes on goes to its usual place. */
    fun toggleColumn(page: Page, prefs: ListPrefs, column: Column): ListPrefs {
        if (column in prefs.columns) return prefs.copy(columns = prefs.columns - column)
        val usual = columns(page)
        if (column !in usual) return prefs
        val after = prefs.columns.indexOfLast { usual.indexOf(it) < usual.indexOf(column) }
        return prefs.copy(columns = prefs.columns.toMutableList().apply { add(after + 1, column) })
    }

    /** [column] one place to the left (-1) or right (1). */
    fun moveColumn(prefs: ListPrefs, column: Column, delta: Int): ListPrefs {
        val at = prefs.columns.indexOf(column)
        val to = at + delta
        if (at < 0 || to !in prefs.columns.indices) return prefs
        return prefs.copy(columns = prefs.columns.toMutableList().apply { removeAt(at); add(to, column) })
    }
}
