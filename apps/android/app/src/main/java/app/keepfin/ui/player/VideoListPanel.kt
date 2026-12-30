package app.keepfin.ui.player

import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.ItemOrder
import app.keepfin.ItemQuery
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.library.ItemArt
import app.keepfin.ui.library.LibraryViews
import app.keepfin.ui.library.rememberBrowsed
import app.keepfin.ui.theme.Studio
import app.keepfin.ui.theme.tabular

private val Ink = app.keepfin.ui.theme.MediaColors.panel

/**
 * What the video list holds, read from the library: the list the video was opened from (its context, else its folder in natural
 * title order), then continue watching and the newest videos. Real items only; [useList] is false for a song's music video.
 */
@Composable
internal fun rememberVideoListSections(vm: StudioViewModel, item: LibraryItem?, ctx: List<String>, useList: Boolean): VideoListSections {
    val key = Triple(item?.id, ctx, useList)
    return rememberBrowsed(vm.lib.browse, key, VideoListSections()) { browse ->
        val now = item ?: return@rememberBrowsed VideoListSections()
        val list = when {
            !useList -> emptyList()
            ctx.size > 1 -> browse.byIds(LibraryViews.windowAround(ctx, now.id))
            else -> browse.top(ItemQuery(spaces = listOf(now.space), kinds = setOf(now.kind), folder = now.folder.trim('/')), 500).sortedWith(LibraryViews.naturalTitles())
        }
        val pool = browse.top(ItemQuery(kinds = setOf(LibraryItemKind.VIDEO), order = ItemOrder.ADDED), 300)
        val resumable = browse.top(ItemQuery(kinds = setOf(LibraryItemKind.VIDEO), resumable = true, order = ItemOrder.RECENT), 24)
        VideoListLogic.sections(now, list, pool, resumable)
    }.value
}

/** The row index of the playing video inside [VideoListContent] (after the "This list" heading), or -1. */
internal fun VideoListSections.scrollTarget(): Int = if (thisList.isEmpty() || playingIndex < 0) -1 else 1 + playingIndex

private fun clock(item: LibraryItem) = item.duration?.let { LibraryViews.mmss(it) }.orEmpty()

private fun statusWord(status: RowStatus) = when (status) { RowStatus.WATCHED -> "Watched"; RowStatus.PLAYING -> "Playing"; RowStatus.NEXT -> "Next"; RowStatus.NONE -> null }

@Composable
private fun Heading(text: String, note: String? = null) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, color = Studio.media.text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f).semantics { heading() })
        if (note != null) Text(note, color = Studio.media.text.copy(alpha = .6f), style = MaterialTheme.typography.labelMedium.tabular())
    }
}

/** One video: [number] (This list only), picture, title, length and what it is to the playing video. */
@Composable
private fun VideoRow(item: LibraryItem, number: Int?, status: RowStatus, progress: Float?, meta: String?, onClick: () -> Unit) {
    val playing = status == RowStatus.PLAYING
    val word = statusWord(status)
    val line = listOfNotNull(clock(item).ifEmpty { null }, word, meta).joinToString(" · ")
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).background(if (playing) Studio.media.text.copy(alpha = .14f) else Color.Transparent)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = listOfNotNull(number?.let { "Number $it" }, item.title, line.ifEmpty { null }).joinToString(", ") }
            .testTag("video-list-row-${item.id}")
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (number != null) Text("$number", color = Studio.media.text.copy(alpha = .7f), style = MaterialTheme.typography.labelLarge.tabular(), modifier = Modifier.width(24.dp))
        Box(Modifier.size(width = 96.dp, height = 54.dp).clip(MaterialTheme.shapes.extraSmall)) {
            ItemArt(item, Modifier.fillMaxSize())
            if (progress != null) LinearProgressIndicator(
                progress = { progress }, modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(3.dp),
                color = Studio.colors.action, trackColor = Studio.media.shade.copy(alpha = .5f),
            )
        }
        Column(Modifier.weight(1f)) {
            Text(item.title, color = Studio.media.text, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (line.isNotEmpty()) Text(line, color = if (playing) Studio.media.text else Studio.media.text.copy(alpha = .65f), style = MaterialTheme.typography.labelMedium.tabular(), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}


/** The list: "This list" numbered, then "More from your library" with the sections that have something. One scroll state, so a rotation keeps the place. */
@Composable
internal fun VideoListContent(sections: VideoListSections, state: LazyListState, onPick: (LibraryItem) -> Unit, modifier: Modifier = Modifier) {
    val more = sections.continueWatching.isNotEmpty() || sections.sameChannel.isNotEmpty() || sections.recent.isNotEmpty()
    LazyColumn(modifier.testTag("video-list"), state = state) {
        if (sections.thisList.isEmpty() && !more) item("empty") {
            Text(
                "Other videos you keep show up here, so you can switch without leaving the player.", color = Studio.media.text.copy(alpha = .72f),
                style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(16.dp).testTag("video-list-empty"),
            )
        }
        if (sections.thisList.isNotEmpty()) {
            item("h-list") { Heading("This list", "${sections.playingIndex.takeIf { it >= 0 }?.plus(1)?.let { "$it of " }.orEmpty()}${sections.thisList.size}") }
            items(sections.thisList, key = { "l-${it.item.id}" }) { row -> VideoRow(row.item, row.number, row.status, row.progress, null) { onPick(row.item) } }
        }
        if (more) item("h-more") { Heading("More from your library") }
        if (sections.continueWatching.isNotEmpty()) {
            item("h-continue") { SubHeading("Continue watching") }
            items(sections.continueWatching, key = { "c-${it.id}" }) { VideoRow(it, null, RowStatus.NONE, LibraryViews.progress(it).takeIf { p -> p > 0f }, VideoListLogic.timeLeft(it)) { onPick(it) } }
        }
        if (sections.sameChannel.isNotEmpty()) {
            item("h-channel") { SubHeading("Same channel") }
            items(sections.sameChannel, key = { "s-${it.id}" }) { VideoRow(it, null, if (it.watched) RowStatus.WATCHED else RowStatus.NONE, null, it.artist) { onPick(it) } }
        }
        if (sections.recent.isNotEmpty()) {
            item("h-recent") { SubHeading("Recently added") }
            items(sections.recent, key = { "r-${it.id}" }) { VideoRow(it, null, if (it.watched) RowStatus.WATCHED else RowStatus.NONE, null, null) { onPick(it) } }
        }
    }
}

@Composable
private fun SubHeading(text: String) {
    Text(text, color = Studio.media.text.copy(alpha = .7f), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 16.dp, top = 10.dp, bottom = 2.dp).semantics { heading() })
}

@Composable
private fun ListHeader(onClose: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("Video list", color = Studio.media.text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).semantics { heading() })
        IconButton(onClick = onClose, modifier = Modifier.size(48.dp).testTag("video-list-close")) { Icon(Icons.Outlined.Close, contentDescription = "Close the video list", tint = Studio.media.text) }
    }
}

/** Taps on the list never reach the video underneath. */
private fun Modifier.swallowTaps() = pointerInput(Unit) { detectTapGestures { } }

/**
 * Portrait: a sheet over the lower part, dragged between half and full height ([fraction] of the window); dragged low it closes.
 * The video above it shrinks to the rest of the window, so it stays visible.
 */
@Composable
internal fun BoxScope.VideoListSheet(
    sections: VideoListSections, state: LazyListState, opacity: Float, fraction: Float, onFraction: (Float) -> Unit, onPick: (LibraryItem) -> Unit, onClose: () -> Unit,
) {
    var height by remember { mutableIntStateOf(1) }
    val latest by rememberUpdatedState(fraction) // the gesture block outlives the value it was made with
    Column(
        Modifier.align(Alignment.BottomCenter).fillMaxWidth().fillMaxHeight(fraction).onSizeChanged { height = it.height.coerceAtLeast(1) }
            .clip(MaterialTheme.shapes.large.copy(bottomStart = CornerSize(0.dp), bottomEnd = CornerSize(0.dp))).background(Ink.copy(alpha = opacity)).swallowTaps().testTag("video-list-sheet"),
    ) {
        Box(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .semantics { contentDescription = "Resize the video list" }
                .clickable(onClickLabel = "Switch between half and full height") { onFraction(if (fraction >= VideoListLogic.SHEET_FULL) VideoListLogic.SHEET_HALF else VideoListLogic.SHEET_FULL) }
                .pointerInput(Unit) {
                    var live = latest
                    detectVerticalDragGestures(
                        onDragStart = { live = latest },
                        onDragEnd = { VideoListLogic.snapSheet(live)?.let(onFraction) ?: onClose() },
                        onVerticalDrag = { change, dy ->
                            change.consume()
                            live = (live - dy / (height / live.coerceAtLeast(0.1f))).coerceIn(0.2f, VideoListLogic.SHEET_FULL)
                            onFraction(live)
                        },
                    )
                }
                .testTag("video-list-handle"),
            contentAlignment = Alignment.Center,
        ) { Box(Modifier.size(width = 40.dp, height = 4.dp).clip(RoundedCornerShape(50)).background(Studio.media.text.copy(alpha = .5f))) }
        ListHeader(onClose)
        VideoListContent(sections, state, onPick, Modifier.weight(1f))
    }
}

/** Landscape, style A: a side panel over the right of the picture; its left edge is a handle that sets the width (260 dp to half the window). */
@Composable
internal fun BoxScope.VideoListPanel(
    sections: VideoListSections, state: LazyListState, opacity: Float, widthDp: Float, windowWidthDp: Float, onWidth: (Float) -> Unit, onWidthDone: () -> Unit,
    onPick: (LibraryItem) -> Unit, onClose: () -> Unit,
) {
    val density = LocalDensity.current
    val latest by rememberUpdatedState(widthDp)
    Row(Modifier.align(Alignment.CenterEnd).fillMaxHeight().width(widthDp.dp).background(Ink.copy(alpha = opacity)).swallowTaps().testTag("video-list-panel")) {
        Box(
            Modifier.fillMaxHeight().width(24.dp)
                .semantics { contentDescription = "Resize the video list" }
                .pointerInput(windowWidthDp) {
                    var live = latest
                    detectHorizontalDragGestures(
                        onDragStart = { live = latest },
                        onDragEnd = onWidthDone, onDragCancel = onWidthDone,
                        onHorizontalDrag = { change, dx ->
                            change.consume()
                            live = VideoListLogic.clampPanelWidth(live - with(density) { dx.toDp().value }, windowWidthDp)
                            onWidth(live)
                        },
                    )
                }
                .testTag("video-list-width-handle"),
            contentAlignment = Alignment.Center,
        ) { Box(Modifier.size(width = 4.dp, height = 40.dp).clip(RoundedCornerShape(50)).background(Studio.media.text.copy(alpha = .5f))) }
        Column(Modifier.weight(1f).statusBarsPadding()) {
            ListHeader(onClose)
            VideoListContent(sections, state, onPick, Modifier.weight(1f))
        }
    }
}

/** Landscape, style B: a row of large cards above the bottom controls, with tabs for the list and the library sections. */
@Composable
internal fun BoxScope.VideoListShelf(sections: VideoListSections, opacity: Float, bottomReserve: androidx.compose.ui.unit.Dp, onPick: (LibraryItem) -> Unit, onClose: () -> Unit) {
    class Tab(val label: String, val rows: List<ListRow>)
    fun plain(items: List<LibraryItem>) = items.map { ListRow(it, 0, if (it.watched) RowStatus.WATCHED else RowStatus.NONE, null) }
    val tabs = listOf(
        Tab("This list", sections.thisList), Tab("Continue watching", plain(sections.continueWatching)),
        Tab("Same channel", plain(sections.sameChannel)), Tab("Recently added", plain(sections.recent)),
    ).filter { it.rows.isNotEmpty() }
    var picked by rememberSaveable { mutableIntStateOf(0) }
    val tab = tabs.getOrNull(picked.coerceAtMost((tabs.size - 1).coerceAtLeast(0)))
    val rowState = rememberLazyListState()
    Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(bottom = bottomReserve).background(Ink.copy(alpha = opacity)).swallowTaps().testTag("video-list-shelf")) {
        Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            LazyRow(Modifier.weight(1f)) {
                items(tabs.size) { i ->
                    val on = tabs[i] === tab
                    Text(
                        tabs[i].label, color = if (on) Studio.media.text else Studio.media.text.copy(alpha = .65f), style = MaterialTheme.typography.labelLarge,
                        modifier = Modifier.heightIn(min = 48.dp).clickable(role = Role.Tab) { picked = i }.padding(horizontal = 12.dp).padding(vertical = 12.dp).testTag("video-shelf-tab-$i"),
                    )
                }
            }
            IconButton(onClick = onClose, modifier = Modifier.size(48.dp).testTag("video-list-close")) { Icon(Icons.Outlined.Close, contentDescription = "Close the video list", tint = Studio.media.text) }
        }
        if (tab == null) Text(
            "Other videos you keep show up here, so you can switch without leaving the player.", color = Studio.media.text.copy(alpha = .72f),
            style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp).testTag("video-list-empty"),
        )
        if (tab != null) LazyRow(Modifier.fillMaxWidth().padding(bottom = 8.dp), state = rowState, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(tab.rows, key = { it.item.id }) { row ->
                val playing = row.status == RowStatus.PLAYING
                Column(
                    Modifier.width(144.dp).clip(MaterialTheme.shapes.small).background(if (playing) Studio.media.text.copy(alpha = .14f) else Color.Transparent)
                        .clickable(role = Role.Button) { onPick(row.item) }.padding(4.dp).testTag("video-list-row-${row.item.id}"),
                ) {
                    Box(Modifier.fillMaxWidth().height(81.dp).clip(MaterialTheme.shapes.extraSmall)) {
                        ItemArt(row.item, Modifier.fillMaxSize())
                        if (row.progress != null) LinearProgressIndicator(progress = { row.progress }, modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(3.dp), color = Studio.colors.action, trackColor = Studio.media.shade.copy(alpha = .5f))
                    }
                    Text(row.item.title, color = Studio.media.text, style = MaterialTheme.typography.labelMedium, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                    Text(listOfNotNull(clock(row.item).ifEmpty { null }, statusWord(row.status)).joinToString(" · "), color = Studio.media.text.copy(alpha = .65f), style = MaterialTheme.typography.labelSmall.tabular(), maxLines = 1)
                }
            }
        }
    }
}


