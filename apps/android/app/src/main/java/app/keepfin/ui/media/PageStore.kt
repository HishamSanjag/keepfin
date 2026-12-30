package app.keepfin.ui.media

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListPrefs
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Lists
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.PageState
import app.keepfin.core.layout.Pages
import app.keepfin.core.layout.SortKey

/** Where page choices are saved; SharedPreferences in the app, a map in tests. */
interface PageSaves {
    fun all(): Map<String, *>
    fun string(key: String): String?
    /** Null takes the choice away. */
    fun put(key: String, value: String?)
}

/**
 * What each page shows and how it lists its items, and whether it is locked: one saved text per page (`page:<wire>`), read and
 * written by the shared core. A space may keep choices of its own (`page:<wire>:<space>`); until it does, it follows its kind.
 */
@Stable
class PageStore(private val saves: PageSaves) {
    private val cells = HashMap<String, MutableState<PageState?>>()
    private val undo = HashMap<String, List<PageState>>()
    private val redo = HashMap<String, List<PageState>>()

    /** Read by [canUndo] and [canRedo] so their buttons follow. */
    private var turns by mutableIntStateOf(0)

    init { migrate() }

    private fun key(page: Page, scope: String?) = "page:${page.wire}" + (scope?.let { ":$it" } ?: "")

    private fun cell(page: Page, scope: String?) = cells.getOrPut(key(page, scope)) {
        mutableStateOf(saves.string(key(page, scope))?.let { Pages.read(page, true, it) } ?: if (scope == null) Pages.defaults(page, true) else null)
    }

    fun state(page: Page, scope: String? = null): PageState = cell(page, scope).value ?: cell(page, null).value!!

    private fun put(page: Page, scope: String?, state: PageState) {
        cell(page, scope).value = state
        saves.put(key(page, scope), Pages.write(state))
        turns++
    }

    /** Changes a page; nothing happens while it is locked. [step] false joins the change to the step before it. */
    fun edit(page: Page, scope: String? = null, step: Boolean = true, change: (PageState) -> PageState) {
        val before = state(page, scope)
        if (before.locked) return
        val after = change(before)
        if (after == before) return
        val k = key(page, scope)
        if (step) undo[k] = (undo[k].orEmpty() + before).takeLast(MAX_UNDO)
        redo.remove(k)
        put(page, scope, after)
    }

    /** A switch of its own for one choice of a list, which works on a locked page too. */
    fun choose(page: Page, change: (ListPrefs) -> ListPrefs) {
        val now = state(page)
        val list = now.list ?: return
        put(page, null, now.copy(list = Lists.normalize(page, true, change(list))))
    }

    /** Sorting is using the page, not arranging it, so it works on a locked page too. */
    fun sort(page: Page, scope: String? = null, sort: SortKey? = null, reverse: Boolean? = null) {
        val now = state(page, scope)
        val list = now.list ?: return
        val next = Lists.normalize(page, true, list.copy(sort = sort ?: list.sort, reverse = reverse ?: list.reverse))
        if (next != list) put(page, scope, now.copy(list = next))
    }

    /** Locking a page also ends its undo list: it is finished. */
    fun setLocked(page: Page, scope: String? = null, locked: Boolean) {
        val now = state(page, scope)
        if (now.locked == locked) return
        val k = key(page, scope)
        undo.remove(k); redo.remove(k)
        put(page, scope, now.copy(locked = locked))
    }

    fun canUndo(page: Page, scope: String? = null): Boolean = turns >= 0 && undo[key(page, scope)].orEmpty().isNotEmpty()
    fun canRedo(page: Page, scope: String? = null): Boolean = turns >= 0 && redo[key(page, scope)].orEmpty().isNotEmpty()

    fun undo(page: Page, scope: String? = null) = turn(page, scope, undo, redo)
    fun redo(page: Page, scope: String? = null) = turn(page, scope, redo, undo)

    private fun turn(page: Page, scope: String?, from: HashMap<String, List<PageState>>, to: HashMap<String, List<PageState>>) {
        val now = state(page, scope)
        val k = key(page, scope)
        val last = from[k]?.lastOrNull() ?: return
        if (now.locked) return
        from[k] = from.getValue(k).dropLast(1)
        to[k] = to[k].orEmpty() + now
        put(page, scope, last)
    }

    /** Puts an unlocked page back as it came; a space goes back to following its kind. */
    fun reset(page: Page, scope: String? = null) {
        if (scope == null) edit(page) { Pages.reset(it) } else if (!state(page, scope).locked) forget(page, scope)
    }

    /** Whether [reset] would change anything. */
    fun canReset(page: Page, scope: String? = null): Boolean {
        val now = state(page, scope)
        return !now.locked && if (scope == null) !now.isDefault else cell(page, scope).value != null
    }

    private fun forget(page: Page, scope: String) {
        val k = key(page, scope)
        undo.remove(k); redo.remove(k)
        cell(page, scope).value = null
        saves.put(k, null)
        turns++
    }

    /** The spaces with choices of their own, each with the page they are about. */
    private fun scoped(): List<Pair<Page, String>> = saves.all().keys.mapNotNull { k ->
        val parts = k.split(':', limit = 3)
        if (parts.size < 3 || parts[0] != "page") null else Page.entries.firstOrNull { it.wire == parts[1] }?.let { it to parts[2] }
    }

    fun lockAll() {
        Page.entries.forEach { setLocked(it, locked = true) }
        scoped().forEach { (page, scope) -> setLocked(page, scope, true) }
    }

    /** Every page as it came, those of single spaces included. The result puts everything back. */
    fun resetAll(): () -> Unit {
        val before = all()
        val own = scoped().map { (page, scope) -> Triple(page, scope, state(page, scope)) }
        own.forEach { (page, scope) -> forget(page, scope) }
        setAll(Page.entries.map { Pages.defaults(it, true) })
        return {
            setAll(before)
            own.forEach { (page, scope, state) -> put(page, scope, state) }
        }
    }

    /** Every page as it is now. */
    fun all(): List<PageState> = Page.entries.map { state(it) }

    /** Shows every page as [pages] has it (a look, a pasted code, an undone look); each keeps its own lock. */
    fun setAll(pages: List<PageState>) = pages.forEach { next ->
        val k = key(next.page, null)
        undo.remove(k); redo.remove(k)
        put(next.page, null, next.copy(locked = state(next.page).locked))
    }

    /** The choices saved before pages had one text each: Home and Library layouts, and the grid, sort and row size of each space. */
    private fun migrate() {
        if (saves.string(MIGRATED) != null) return
        val old = saves.all()
        for ((name, page) in listOf("homeLayout" to Page.Home, "libraryLayout" to Page.Library)) {
            (old[name] as? String)?.let { saves.put(key(page, null), Pages.write(Pages.read(page, true, it))) }
        }
        if (old["libraryGrid"] == true) write(Page.Downloads, null) { it.copy(style = ListStyle.Grid) }
        val spaces = old.keys.mapNotNull { k -> PREFIXES.firstOrNull { k.startsWith(it) }?.let { k.removePrefix(it) } }.toSet()
        for (name in spaces) {
            // a music space's tab was saved as "<space>:<TAB>"
            val space = name.substringBefore(':')
            val tab = name.substringAfter(':', "")
            val pages = when (tab) { "SONGS" -> listOf(Page.Songs); "ALBUMS" -> listOf(Page.Albums); "" -> listOf(Page.Songs, Page.Albums, Page.Files); else -> emptyList() }
            val scope = space.takeIf { it != "home" }
            for (page in pages) {
                (old["grid:$name"] as? Boolean)?.let { grid -> write(page, scope) { it.copy(style = if (grid) ListStyle.Grid else ListStyle.List) } }
                (old["sort:$name"] as? String)?.let { sort -> OLD_SORTS[sort]?.let { key -> write(page, scope) { it.copy(sort = key) } } }
                if (old["compact:$name"] == false) write(page, scope) { it.copy(size = ItemSize.Large) }
            }
        }
        saves.put(MIGRATED, "1")
    }

    private fun write(page: Page, scope: String?, change: (ListPrefs) -> ListPrefs) {
        val saved = saves.string(key(page, scope))?.let { Pages.read(page, true, it) } ?: Pages.defaults(page, true)
        val list = saved.list ?: return
        saves.put(key(page, scope), Pages.write(saved.copy(list = Lists.normalize(page, true, change(list)))))
    }

    private companion object {
        const val MAX_UNDO = 60
        const val MIGRATED = "pagesMigrated"
        val PREFIXES = listOf("grid:", "sort:", "compact:")
        val OLD_SORTS = mapOf(
            "ADDED" to SortKey.Added, "TITLE" to SortKey.Title, "ARTIST" to SortKey.Artist, "DURATION" to SortKey.Duration,
            "SIZE" to SortKey.Size, "MOST_PLAYED" to SortKey.Plays,
        )
    }
}
