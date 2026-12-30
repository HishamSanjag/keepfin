package app.keepfin.ui.media

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.core.layout.CardKind
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.SectionPref
import app.keepfin.core.layout.SectionStyle
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.RowTextAction
import app.keepfin.ui.theme.caption
import app.keepfin.ui.theme.rowHeight
import app.keepfin.ui.theme.tabular

/** A grid section wraps to at most this many rows, then offers See all. */
private const val GRID_ROWS = 3
private const val LIST_ROWS = 6
private const val LINE_ROWS = 8

private const val DIMMED = .45f

/** What a section's header says besides its title: the See all action (its label and tag), a count and a small badge ("3 new"). */
class SectionHead(
    val onSeeAll: (() -> Unit)? = null,
    val seeAllLabel: String = "See all",
    val seeAllTag: String? = null,
    val badge: String? = null,
    val modifier: Modifier = Modifier,
    val count: Int? = null,
)

/** One thing of a section, drawable in every shape: as a card, or from its picture and two lines. */
class Entry(
    val key: Any,
    val title: String,
    val line: String?,
    val onClick: () -> Unit,
    val art: @Composable (Modifier) -> Unit,
    val onLongClick: (() -> Unit)? = null,
    val tag: String? = null,
    val card: @Composable () -> Unit,
)

/**
 * A section of a page: its title and what it holds. [entries] take any shape; [whole] draws itself (spaces, new releases), and
 * [rows] is a long list drawn lazily (an artist's songs), of which the edit mode shows a few [entries].
 */
class SectionSpec(
    val id: String,
    val title: String,
    val kind: CardKind = CardKind.Square,
    val entries: List<Entry> = emptyList(),
    val head: SectionHead = SectionHead(),
    val extra: (@Composable () -> Unit)? = null,
    val whole: (@Composable () -> Unit)? = null,
    val rows: (LazyListScope.() -> Unit)? = null,
) {
    val isEmpty: Boolean get() = entries.isEmpty() && extra == null && whole == null && rows == null
}

/** The one heading of a part of a page: title, count, badge and, at the end, See all or [trailing]. */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier, head: SectionHead = SectionHead(), trailing: (@Composable () -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp, top = 12.dp).then(head.modifier),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).semantics { heading() })
            head.count?.let { Text("$it", style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 8.dp)) }
            if (head.badge != null) Text(
                head.badge, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.padding(start = 8.dp).background(MaterialTheme.colorScheme.primary, MaterialTheme.shapes.small).padding(horizontal = 8.dp, vertical = 2.dp).testTag(UiTags.LIB_NEW_BADGE),
            )
        }
        if (trailing != null) trailing()
        else if (head.onSeeAll != null) RowTextAction(head.seeAllLabel, head.onSeeAll, Modifier.testTag(head.seeAllTag ?: "see-all"))
    }
}

internal fun LazyListScope.sectionHeader(key: String, title: String, head: SectionHead = SectionHead()) {
    item("head-$key", contentType = "head") { SectionHeader(title, head = if (head.seeAllTag == null && head.onSeeAll != null) head.tagged("see-all-$key") else head) }
}

private fun SectionHead.tagged(tag: String) = SectionHead(onSeeAll, seeAllLabel, tag, badge, modifier, count)

/** The section as the page shows it when it is not being arranged. */
internal fun LazyListScope.viewSection(pref: SectionPref, spec: SectionSpec) {
    if (spec.isEmpty) return
    sectionHeader(pref.id, spec.title, spec.head)
    val rows = spec.rows
    if (rows != null) rows()
    else item("body-${pref.id}", contentType = pref.style) { SectionBody(spec, pref.style, pref.size) }
}

/** A section's items in one of the five shapes. [limit] cuts them off for the edit mode's preview. */
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
internal fun SectionBody(spec: SectionSpec, style: SectionStyle, size: ItemSize, modifier: Modifier = Modifier, preview: Boolean = false) {
    val whole = spec.whole
    CompositionLocalProvider(LocalItemSize provides size) {
        if (whole != null) { Box(modifier) { whole() }; return@CompositionLocalProvider }
        val entries = if (preview) spec.entries.take(LIST_ROWS) else spec.entries
        var open by rememberSaveable(spec.id) { mutableStateOf(false) }
        // without somewhere to go for See all, a cut-off section opens in place
        val expands = spec.head.onSeeAll == null && !preview
        @Composable fun more(limit: Int) {
            if (expands && entries.size > limit) RowTextAction(if (open) "Show less" else "See all", { open = !open }, Modifier.padding(start = 8.dp).testTag("expand-${spec.id}"))
        }
        fun cut(limit: Int) = if (open && expands) entries else entries.take(limit)
        when (style) {
            SectionStyle.Row -> {
                val state = rememberLazyListState()
                LazyRow(
                    modifier, state = state, flingBehavior = rememberSnapFlingBehavior(state),
                    contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(CardGap),
                ) {
                    items(entries, key = { it.key }) { it.card() }
                    spec.extra?.let { extra -> item("extra") { extra() } }
                }
            }
            SectionStyle.Grid -> BoxWithConstraints(modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                val perRow = cardsPerRow(maxWidth.value, rememberCardWidth(spec.kind).value, CardGap.value)
                val limit = perRow * GRID_ROWS
                // photos keep their own shapes
                val cell = if (spec.kind == CardKind.Photo) null else cellWidth(maxWidth.value, perRow, CardGap.value).dp
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    CompositionLocalProvider(LocalCellWidth provides cell) {
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(CardGap), verticalArrangement = Arrangement.spacedBy(CardGap)) {
                            cut(limit).forEach { key(it.key) { it.card() } }
                            spec.extra?.invoke()
                        }
                    }
                    more(limit)
                }
            }
            SectionStyle.Tiles -> Column(modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                cut(LINE_ROWS).chunked(2).forEach { pair ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        pair.forEach { key(it.key) { TileEntry(it, Modifier.weight(1f)) } }
                        if (pair.size < 2) Spacer(Modifier.weight(1f))
                    }
                }
                more(LINE_ROWS)
            }
            else -> Column(modifier.fillMaxWidth()) {
                val limit = if (style == SectionStyle.List) LIST_ROWS else LINE_ROWS
                cut(limit).forEach { entry -> key(entry.key) { if (style == SectionStyle.List) ListEntry(entry, spec.kind, size) else LineEntry(entry) } }
                spec.extra?.let { Box(Modifier.padding(horizontal = 16.dp)) { it() } }
                more(limit)
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
private fun Modifier.entryClick(entry: Entry): Modifier =
    combinedClickable(role = Role.Button, onClick = entry.onClick, onLongClick = entry.onLongClick, onLongClickLabel = "More actions".takeIf { entry.onLongClick != null })
        .then(entry.tag?.let { Modifier.testTag(it) } ?: Modifier)

@Composable
private fun ListEntry(entry: Entry, kind: CardKind, size: ItemSize) {
    val art = 48.dp * size.factor.toFloat()
    Row(
        Modifier.fillMaxWidth().heightIn(min = rowHeight(56.dp * size.factor.toFloat())).entryClick(entry).padding(horizontal = 16.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        entry.art(if (kind == CardKind.Video) Modifier.size(width = art * 16 / 9, height = art) else Modifier.size(art))
        Column(Modifier.weight(1f)) {
            Text(entry.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            entry.line?.let { Text(it, style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

/** A line of words without a picture: the title and, at the end, the second line. */
@Composable
private fun LineEntry(entry: Entry) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).entryClick(entry).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(entry.title, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        entry.line?.let { Text(it, style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 150.dp)) }
    }
}

@Composable
private fun TileEntry(entry: Entry, modifier: Modifier) {
    Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = modifier) {
        Row(Modifier.heightIn(min = 56.dp).entryClick(entry), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            entry.art(Modifier.size(56.dp))
            Text(entry.title, style = MaterialTheme.typography.caption, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 8.dp))
        }
    }
}

/** A hidden section, drawn only while editing, is dimmed. */
internal fun dimmed(visible: Boolean): Modifier = if (visible) Modifier else Modifier.alpha(DIMMED)
