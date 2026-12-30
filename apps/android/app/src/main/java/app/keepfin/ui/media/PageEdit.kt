package app.keepfin.ui.media

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Redo
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.DragHandle
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.core.layout.CardPrefs
import app.keepfin.core.layout.CardSizes
import app.keepfin.core.layout.CardText
import app.keepfin.core.layout.ItemSize
import app.keepfin.core.layout.Page
import app.keepfin.core.layout.PageLayout
import app.keepfin.core.layout.PageLayouts
import app.keepfin.core.layout.SectionPref
import app.keepfin.core.layout.SectionStyle
import app.keepfin.ui.StudioSheet
import app.keepfin.ui.UiPreferences
import sh.calvin.reorderable.ReorderableItem
import sh.calvin.reorderable.ReorderableLazyListState
import kotlin.math.roundToInt

/** Customizing a page: it is unlocked while this goes on, and every change shows at once and can be undone. */
@Stable
class PageEditor(val page: Page, private val prefs: UiPreferences) {
    private val store get() = prefs.pages

    /** The section whose choices are open. */
    var open by mutableStateOf<String?>(null)

    private var dragging = false
    private var dragged = false

    private var customizing by mutableStateOf(false)
    var editing: Boolean
        get() = customizing
        set(value) { customizing = value; store.setLocked(page, locked = !value); if (!value) open = null }

    val layout: PageLayout get() = store.state(page).layout

    /** The sections to draw, in order: hidden ones only while customizing (dimmed). */
    val sections: List<SectionPref> get() = editing.let { all -> layout.sections.filter { it.visible || all } }

    private fun change(step: Boolean = true, edit: (PageLayout) -> PageLayout) = store.edit(page, step = step) { it.copy(layout = edit(it.layout)) }

    fun toggle(id: String) = change { PageLayouts.toggle(it, id) }
    fun style(id: String, style: SectionStyle) = change { PageLayouts.setStyle(it, id, style) }
    fun size(id: String, size: ItemSize) = change { PageLayouts.setSize(it, id, size) }
    fun step(id: String, delta: Int) = change { PageLayouts.step(it, id, delta) }
    fun add(id: String) { change { PageLayouts.add(it, id) }; open = id }
    fun remove(id: String) = change { PageLayouts.remove(it, id) }

    fun startDrag() { dragging = true; dragged = false }
    fun endDrag() { dragging = false }

    /** [id] dragged over [target]; one drag is one step to undo. */
    fun drag(id: String, target: String) {
        val after = layout.sections.indexOfFirst { it.id == id } < layout.sections.indexOfFirst { it.id == target }
        change(step = !dragged) { PageLayouts.move(it, id, target, after) }
        if (dragging) dragged = true
    }

    val canUndo: Boolean get() = store.canUndo(page)
    val canRedo: Boolean get() = store.canRedo(page)
    fun undo() = store.undo(page)
    fun redo() = store.redo(page)

    fun reset() {
        store.reset(page)
        prefs.chooseCardPrefs(CardPrefs())
    }
}

/** The editor of a page; Back and leaving the page end customizing and lock it again. */
@Composable
fun rememberPageEditor(page: Page, prefs: UiPreferences): PageEditor {
    val editor = remember(page, prefs) { PageEditor(page, prefs) }
    BackHandler(enabled = editor.editing) { editor.editing = false }
    DisposableEffect(editor) {
        // a page left unlocked when the app was closed is finished
        if (!editor.editing) editor.editing = false
        onDispose { editor.editing = false }
    }
    return editor
}

/** The pencil of a page's top bar: "Customize Home" starts customizing, and the same button ends it. */
@Composable
fun RowScope.EditPageButton(editor: PageEditor, name: String) {
    IconButton(onClick = { editor.editing = !editor.editing }, modifier = Modifier.testTag("edit-page")) {
        if (editor.editing) Icon(Icons.Outlined.Check, contentDescription = "Done customizing $name")
        else Icon(Icons.Outlined.Edit, contentDescription = "Customize $name")
    }
}

/** The page's sections while customizing: each a card with a handle, an eye, its choices and what it looks like. */
internal fun LazyListScope.editSections(editor: PageEditor, reorder: ReorderableLazyListState, sections: List<Pair<SectionPref, SectionSpec>>) {
    items(sections, key = { "section-" + it.first.id }, contentType = { "edit" }) { (pref, spec) ->
        ReorderableItem(reorder, key = "section-" + pref.id) { lifted ->
            val handle = Modifier.longPressDraggableHandle(onDragStarted = { editor.startDrag() }, onDragStopped = { editor.endDrag() })
            EditCard(editor, pref, spec, handle, lifted)
        }
    }
}

@Composable
private fun EditCard(editor: PageEditor, pref: SectionPref, spec: SectionSpec, handle: Modifier, lifted: Boolean) {
    val open = editor.open == pref.id
    val index = editor.layout.sections.indexOfFirst { it.id == pref.id }
    val last = editor.layout.sections.lastIndex
    val title = spec.title
    fun toggleOpen() { editor.open = if (open) null else pref.id }
    Surface(
        shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow, shadowElevation = if (lifted) 6.dp else 0.dp,
        border = BorderStroke(1.dp, if (open) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("section-${pref.id}"),
    ) {
        Column {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    handle.size(48.dp).testTag("section-handle-${pref.id}").semantics {
                        contentDescription = "Move $title"
                        customActions = listOfNotNull(
                            CustomAccessibilityAction("Move up") { editor.step(pref.id, -1); true }.takeIf { index > 0 },
                            CustomAccessibilityAction("Move down") { editor.step(pref.id, 1); true }.takeIf { index < last },
                        )
                    },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Outlined.DragHandle, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                Row(
                    Modifier.weight(1f).heightIn(min = 48.dp).clickable(onClickLabel = if (open) "Close the choices" else "Choose how it looks", onClick = ::toggleOpen)
                        .semantics { stateDescription = if (open) "Open" else "Closed" }.testTag("section-open-${pref.id}"),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { heading() })
                    Icon(if (open) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { editor.toggle(pref.id) }, modifier = Modifier.testTag("section-eye-${pref.id}")) {
                    if (pref.visible) Icon(Icons.Outlined.Visibility, contentDescription = "Hide $title") else Icon(Icons.Outlined.VisibilityOff, contentDescription = "Show $title")
                }
            }
            if (open) SectionChoices(editor, pref, index, last)
            if (spec.isEmpty) Text(
                "Nothing to show here yet. You can still move or hide it.", style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = dimmed(pref.visible).padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
            ) else Box(dimmed(pref.visible).padding(bottom = 8.dp)) {
                SectionBody(spec, pref.style, pref.size, preview = true)
                // the preview is a picture of the section: a tap on it opens the choices
                Box(Modifier.matchParentSize().clickable(interactionSource = null, indication = null, onClick = ::toggleOpen))
            }
        }
    }
}

@Composable
private fun SectionChoices(editor: PageEditor, pref: SectionPref, index: Int, last: Int) {
    val styles = PageLayouts.styles(editor.page, pref.id)
    Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
        if (styles.size > 1) {
            Text("Shape", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                styles.forEach { style ->
                    FilterChip(selected = pref.style == style, colors = choiceChipColors(), onClick = { editor.style(pref.id, style) }, label = { Text(style.label) }, modifier = Modifier.testTag("section-style-${style.wire}"))
                }
            }
            Text("Size", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ItemSize.entries.forEach { size ->
                    FilterChip(
                        selected = pref.size == size, colors = choiceChipColors(), onClick = { editor.size(pref.id, size) }, label = { Text(size.wire.uppercase()) },
                        modifier = Modifier.testTag("section-size-${size.wire}").semantics { contentDescription = sizeName(size) },
                    )
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TextButton(onClick = { editor.step(pref.id, -1) }, enabled = index > 0, modifier = Modifier.heightIn(min = 48.dp)) { Text("Move up") }
            TextButton(onClick = { editor.step(pref.id, 1) }, enabled = index < last, modifier = Modifier.heightIn(min = 48.dp)) { Text("Move down") }
            if (PageLayouts.isOwn(pref.id)) TextButton(onClick = { editor.remove(pref.id) }, modifier = Modifier.heightIn(min = 48.dp).testTag("section-remove")) { Text("Remove") }
        }
    }
}

/** A chosen chip stands out on a sheet and on a card alike. */
@Composable
internal fun choiceChipColors() = FilterChipDefaults.filterChipColors(
    selectedContainerColor = MaterialTheme.colorScheme.primary, selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
)

internal fun sizeName(size: ItemSize) = when (size) { ItemSize.Small -> "Small"; ItemSize.Medium -> "Medium"; ItemSize.Large -> "Large" }

private val TextChoices = listOf(CardText.Full to "Title and info", CardText.Title to "Title", CardText.None to "None")

/** The card size and the text under cards, for every page. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CardChoices(prefs: UiPreferences, modifier: Modifier = Modifier) {
    val card = prefs.cardPrefs
    Column(modifier) {
        Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Card size", style = MaterialTheme.typography.labelLarge, modifier = Modifier.width(80.dp))
            Slider(
                value = card.scale.toFloat(), onValueChange = { prefs.chooseCardPrefs(card.copy(scale = CardSizes.clampScale((it * 100).roundToInt() / 100.0))) },
                valueRange = CardSizes.MIN_SCALE.toFloat()..CardSizes.MAX_SCALE.toFloat(), steps = 8,
                modifier = Modifier.weight(1f).semantics { contentDescription = "Card size" }.testTag("card-size"),
            )
            Text("${(card.scale * 100).roundToInt()}%", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(start = 8.dp).width(44.dp))
        }
        // The label sits above the control so each choice gets a third of the width; a long choice wraps instead of clipping.
        Text("Text under cards", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 4.dp, bottom = 4.dp))
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            TextChoices.forEachIndexed { index, (value, label) ->
                SegmentedButton(
                    selected = card.text == value, onClick = { prefs.chooseCardPrefs(card.copy(text = value)) },
                    shape = SegmentedButtonDefaults.itemShape(index, TextChoices.size), icon = {},
                    modifier = Modifier.heightIn(min = 48.dp).testTag("card-text-${value.wire}"),
                ) { Text(label, maxLines = 2, textAlign = TextAlign.Center, style = MaterialTheme.typography.labelMedium, modifier = Modifier.testTag("card-text-label-${value.wire}")) }
            }
        }
    }
}

/** The bar of customizing, above the bottom navigation: undo, redo, add, the cards, reset and Done. */
@Composable
fun EditBar(prefs: UiPreferences, editor: PageEditor, modifier: Modifier = Modifier, choices: List<OwnChoice> = emptyList()) {
    var cards by rememberSaveable { mutableStateOf(false) }
    var adding by rememberSaveable { mutableStateOf(false) }
    Surface(color = MaterialTheme.colorScheme.surfaceContainerHigh, modifier = modifier.fillMaxWidth().testTag("edit-bar")) {
        Column {
            HorizontalDivider()
            Column(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) {
                if (cards) CardChoices(prefs, Modifier.padding(horizontal = 4.dp))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = editor::undo, enabled = editor.canUndo, modifier = Modifier.testTag("edit-undo")) { Icon(Icons.AutoMirrored.Outlined.Undo, contentDescription = "Undo") }
                    IconButton(onClick = editor::redo, enabled = editor.canRedo, modifier = Modifier.testTag("edit-redo")) { Icon(Icons.AutoMirrored.Outlined.Redo, contentDescription = "Redo") }
                    Box(Modifier.weight(1f))
                    TextButton(onClick = { cards = !cards }, modifier = Modifier.heightIn(min = 48.dp).testTag("edit-cards").semantics { stateDescription = if (cards) "Open" else "Closed" }) { Text("Cards") }
                    TextButton(onClick = editor::reset, modifier = Modifier.heightIn(min = 48.dp).testTag("edit-reset")) { Text("Reset") }
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    if (editor.page == Page.Home || editor.page == Page.Library) TextButton(onClick = { adding = true }, modifier = Modifier.heightIn(min = 48.dp).testTag("edit-add")) {
                        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text("Add a section", modifier = Modifier.padding(start = 6.dp))
                    } else Box(Modifier)
                    Button(onClick = { editor.editing = false }, modifier = Modifier.heightIn(min = 48.dp).testTag("edit-done")) { Text("Done") }
                }
            }
        }
    }
    if (adding) AddSectionSheet(editor, choices) { adding = false }
}

/** Something of the person's own that can be a section: its section id, name and the group it is listed under. */
data class OwnChoice(val id: String, val name: String, val group: String)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddSectionSheet(editor: PageEditor, choices: List<OwnChoice>, onDismiss: () -> Unit) {
    val there = editor.layout.sections.filter { it.visible }.map { it.id }.toSet()
    val free = choices.filter { it.id !in there }
    StudioSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        LazyColumn(Modifier.fillMaxWidth().navigationBarsPadding().testTag("add-section")) {
            item("title") { Text("Add a section", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp).semantics { heading() }) }
            if (free.isEmpty()) item("none") {
                Text("Make a playlist or a space first, then it can be a section here.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp))
            }
            free.groupBy { it.group }.forEach { (group, list) ->
                item("group-$group") { Text(group, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(start = 20.dp, top = 12.dp, bottom = 4.dp).semantics { heading() }) }
                items(list, key = { it.id }) { choice ->
                    Text(
                        choice.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.fillMaxWidth().clickable { editor.add(choice.id); onDismiss() }.padding(horizontal = 20.dp, vertical = 14.dp).testTag("add-${choice.id}"),
                    )
                }
            }
        }
    }
}
