package app.keepfin.ui.media

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.Reorder
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.ViewList
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.keepfin.core.layout.HeaderStyle
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.ListStyle
import app.keepfin.core.layout.Lists
import app.keepfin.core.layout.Page
import app.keepfin.ui.StudioSheet
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.RowSeparator

/** Which page's choices a list shows; [scope] is the space it stands in, which may have choices of its own. */
data class PageRef(val page: Page, val scope: String? = null)

fun PageStore.state(ref: PageRef) = state(ref.page, ref.scope)

/** The one button of a list's tool row: sorting and the look of the list. */
@Composable
fun ViewButton(store: PageStore, ref: PageRef, modifier: Modifier = Modifier, tag: String = UiTags.LIB_SORT_VIEW) {
    var open by rememberSaveable { mutableStateOf(false) }
    TextButton(onClick = { open = true }, modifier = modifier.heightIn(min = 48.dp).testTag(tag)) {
        Icon(Icons.Outlined.Tune, contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text("View")
    }
    if (open) ViewSheet(store, ref) { open = false }
}

private fun styleIcon(style: ListStyle) = when (style) {
    ListStyle.Grid -> Icons.Outlined.GridView
    ListStyle.Compact -> Icons.Outlined.Reorder
    else -> Icons.Outlined.ViewList
}

/** A banner shows as it is on a phone; "beside the list" has no room, so it is a banner too. */
fun phoneHeader(style: HeaderStyle?): HeaderStyle = if (style == HeaderStyle.Slim) HeaderStyle.Slim else HeaderStyle.Banner

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ViewSheet(store: PageStore, ref: PageRef, onDismiss: () -> Unit) {
    val state = store.state(ref)
    val list = state.list ?: return
    val locked = state.locked
    StudioSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(bottom = 8.dp).testTag("view-sheet")) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(if (locked) Icons.Outlined.Lock else Icons.Outlined.LockOpen, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    if (locked) "Locked, so nothing changes by accident" else "Unlocked. Lock it when it looks right.",
                    style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
                )
                TextButton(onClick = { store.setLocked(ref.page, ref.scope, !locked) }, modifier = Modifier.heightIn(min = 48.dp).testTag("view-lock")) { Text(if (locked) "Unlock" else "Lock") }
            }
            RowSeparator()
            val sorts = Lists.sorts(ref.page)
            Title("Sort by")
            Column(Modifier.selectableGroup()) {
                sorts.forEach { sort ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(list.sort == sort, role = Role.RadioButton) { store.sort(ref.page, ref.scope, sort = sort) }
                            .padding(horizontal = 20.dp).testTag("sort-${sort.wire}"),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(list.sort == sort, onClick = null)
                        Text(sort.label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(start = 12.dp))
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(list.reverse, role = Role.Switch) { store.sort(ref.page, ref.scope, reverse = it) }
                    .padding(horizontal = 20.dp).testTag("sort-reverse"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Reverse the order", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Switch(list.reverse, onCheckedChange = null)
            }
            val styles = Lists.styles(ref.page, true)
            if (styles.size > 1) {
                RowSeparator()
                Title("Show as")
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    styles.forEach { style ->
                        val chosen = list.style == style
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = if (chosen) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerHigh,
                            border = if (chosen) BorderStroke(1.dp, MaterialTheme.colorScheme.primary) else null,
                            modifier = Modifier.weight(1f).selectable(chosen, enabled = !locked, role = Role.RadioButton) { store.edit(ref.page, ref.scope) { it.copy(list = it.list?.copy(style = style)) } }.testTag("view-${style.wire}"),
                        ) {
                            Column(Modifier.padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(styleIcon(style), contentDescription = null, tint = if (locked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                                Text(style.label, style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                }
            }
            Title("Size")
            Chips(ItemSize.entries, list.size, !locked, { it.wire.uppercase() }, { "view-size-${it.wire}" }, ::sizeName) { size -> store.edit(ref.page, ref.scope) { it.copy(list = it.list?.copy(size = size)) } }
            val heads = Lists.headers(ref.page).filter { it != HeaderStyle.Side }
            if (heads.isNotEmpty()) {
                Title("Top of the page")
                Chips(heads, phoneHeader(list.header), !locked, { it.label }, { "view-head-${it.wire}" }, { it.label }) { header -> store.edit(ref.page, ref.scope) { it.copy(list = it.list?.copy(header = header)) } }
            }
            RowSeparator()
            TextButton(onClick = { store.reset(ref.page, ref.scope) }, enabled = store.canReset(ref.page, ref.scope), modifier = Modifier.padding(horizontal = 8.dp).heightIn(min = 48.dp).testTag("view-reset")) {
                Text("Reset this page")
            }
        }
    }
}

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 20.dp, top = 12.dp, bottom = 4.dp).semantics { heading() })
}

@Composable
private fun <T> Chips(options: List<T>, selected: T, enabled: Boolean, label: (T) -> String, tag: (T) -> String, spoken: (T) -> String, onChoose: (T) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEach { option ->
            FilterChip(
                selected = option == selected, colors = choiceChipColors(), onClick = { onChoose(option) }, enabled = enabled, label = { Text(label(option)) },
                modifier = Modifier.testTag(tag(option)).semantics { contentDescription = spoken(option) },
            )
        }
    }
}
