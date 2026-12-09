package app.keepfin.ui.player

import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.LibraryViewsKeys
import app.keepfin.ui.library.LibraryViews

/** How one row of "This list" reads next to the playing video. */
internal enum class RowStatus { NONE, WATCHED, PLAYING, NEXT }

/** A numbered row of the list the video was opened from; [progress] is set only when a resume position is known. */
internal data class ListRow(val item: LibraryItem, val number: Int, val status: RowStatus, val progress: Float?)

/** What the video list shows: the list itself, then the library sections (each capped, empty ones are simply empty). */
internal data class VideoListSections(
    val thisList: List<ListRow> = emptyList(),
    val continueWatching: List<LibraryItem> = emptyList(),
    val sameChannel: List<LibraryItem> = emptyList(),
    val recent: List<LibraryItem> = emptyList(),
) {
    /** The index of the playing row in [thisList], or -1. */
    val playingIndex: Int get() = thisList.indexOfFirst { it.status == RowStatus.PLAYING }
}

/** Which sections the person wants (Settings › Video player). */
internal data class VideoListShow(val thisList: Boolean = true, val continueWatching: Boolean = true, val sameChannel: Boolean = true, val recent: Boolean = true) {
    fun apply(s: VideoListSections) = VideoListSections(
        if (thisList) s.thisList else emptyList(),
        if (continueWatching) s.continueWatching else emptyList(),
        if (sameChannel) s.sameChannel else emptyList(),
        if (recent) s.recent else emptyList(),
    )
}

/** Where the list sits: a bottom sheet, a side panel or a bottom shelf. */
internal enum class ListLayout { SHEET, PANEL, SHELF }

/** The pure rules of the video list (what is in it, where it sits, how wide it may be). */
internal object VideoListLogic {
    const val MAX_PER_SECTION = 12
    const val STYLE_PANEL = "panel"
    const val STYLE_SHELF = "shelf"
    const val MIN_PANEL_DP = 260f
    const val DEFAULT_PANEL_DP = 340f
    const val MIN_OPACITY = 0.6f
    const val MAX_OPACITY = 0.95f

    /**
     * The layout for a window of [widthDp] x [heightDp]: taller than wide (a standing phone, a narrow split-screen window) is
     * always the sheet; wider than tall is the side panel, or the shelf when [style] asks for it. The window decides, not the device.
     */
    fun layout(widthDp: Float, heightDp: Float, style: String): ListLayout =
        if (widthDp <= heightDp) ListLayout.SHEET else if (style == STYLE_SHELF) ListLayout.SHELF else ListLayout.PANEL

    /** The panel width kept between 260 dp and half the window (never below 260 dp on a very narrow window). */
    fun clampPanelWidth(widthDp: Float, windowWidthDp: Float): Float = widthDp.coerceIn(MIN_PANEL_DP, maxOf(MIN_PANEL_DP, windowWidthDp / 2f))

    const val SHEET_HALF = 0.5f
    const val SHEET_FULL = 0.82f

    /** Where a dragged sheet settles (its share of the window's height): half, full, or null to close it. */
    fun snapSheet(fraction: Float): Float? = if (fraction < 0.35f) null else if (fraction > 0.66f) SHEET_FULL else SHEET_HALF

    fun clampOpacity(value: Float): Float = (Math.round(value.coerceIn(MIN_OPACITY, MAX_OPACITY) * 20) / 20f)

    /**
     * The sections for [current]. [listItems] is the list it was opened from (in order), [pool] the library's videos (newest first)
     * and [resumable] videos with a saved place (last watched first). Each library section leaves out the playing video and holds
     * at most [MAX_PER_SECTION].
     */
    fun sections(current: LibraryItem?, listItems: List<LibraryItem>, pool: List<LibraryItem>, resumable: List<LibraryItem>): VideoListSections {
        val at = listItems.indexOfFirst { it.id == current?.id }
        val rows = listItems.mapIndexed { i, item ->
            val status = when {
                i == at -> RowStatus.PLAYING
                at >= 0 && i == at + 1 -> RowStatus.NEXT
                item.watched -> RowStatus.WATCHED
                else -> RowStatus.NONE
            }
            val progress = if (item.watched || (item.position ?: 0.0) <= 0.0 || (item.duration ?: 0.0) <= 0.0) null else LibraryViews.progress(item)
            ListRow(item, i + 1, status, progress)
        }
        val others = pool.filter { it.id != current?.id && it.kind == LibraryItemKind.VIDEO }
        val channel = LibraryViewsKeys.fold(current?.artist)
        return VideoListSections(
            thisList = rows,
            continueWatching = LibraryViews.continueWatching(resumable).filter { it.id != current?.id && it.kind == LibraryItemKind.VIDEO }.take(MAX_PER_SECTION),
            sameChannel = if (channel.isEmpty()) emptyList() else others.filter { LibraryViewsKeys.fold(it.artist) == channel }.take(MAX_PER_SECTION),
            recent = others.sortedByDescending { it.addedAt }.take(MAX_PER_SECTION),
        )
    }

    /** "8 min left" for a video with a saved place, null when there is none. */
    fun timeLeft(item: LibraryItem): String? {
        val duration = item.duration ?: return null
        val left = duration - (item.position ?: return null)
        if (left <= 0) return null
        val minutes = Math.ceil(left / 60.0).toInt()
        return if (minutes >= 60) "${minutes / 60} h ${minutes % 60} min left" else "$minutes min left"
    }
}
