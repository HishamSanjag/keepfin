@file:OptIn(ExperimentalJsExport::class)

package app.keepfin.core.layout

import app.keepfin.core.json.jsonQuote

// The JavaScript surface of pages, lists and looks (see packages/shared/core/pages.ts): saved JSON text in, JSON text out.

private fun page(wire: String) = Page.of(wire) ?: Page.Home
private fun words(items: List<Pair<String, String>>) = items.joinToString(",", "[", "]") { "{\"id\":${jsonQuote(it.first)},\"label\":${jsonQuote(it.second)}}" }

@JsExport
fun pageReadJson(pageWire: String, phone: Boolean, savedJson: String): String = Pages.write(Pages.read(page(pageWire), phone, savedJson))

@JsExport
fun pageIsDefault(pageWire: String, phone: Boolean, savedJson: String): Boolean = Pages.read(page(pageWire), phone, savedJson).isDefault

@JsExport
fun pageResetJson(pageWire: String, phone: Boolean, savedJson: String): String = Pages.write(Pages.reset(Pages.read(page(pageWire), phone, savedJson)))

/** [action]: toggle, style, size, add, remove, before, after, step. */
@JsExport
fun pageSectionJson(pageWire: String, phone: Boolean, savedJson: String, action: String, id: String, value: String): String {
    val state = Pages.read(page(pageWire), phone, savedJson)
    val layout = state.layout
    val next = when (action) {
        "toggle" -> PageLayouts.toggle(layout, id)
        "style" -> SectionStyle.of(value)?.let { PageLayouts.setStyle(layout, id, it) } ?: layout
        "size" -> PageLayouts.setSize(layout, id, ItemSize.of(value))
        "add" -> PageLayouts.add(layout, id)
        "remove" -> PageLayouts.remove(layout, id)
        "before" -> PageLayouts.move(layout, id, value, false)
        "after" -> PageLayouts.move(layout, id, value, true)
        "step" -> PageLayouts.step(layout, id, value.toIntOrNull() ?: 0)
        else -> layout
    }
    return Pages.write(state.copy(layout = next))
}

@JsExport
fun pageColumnJson(pageWire: String, phone: Boolean, savedJson: String, action: String, column: String): String {
    val state = Pages.read(page(pageWire), phone, savedJson)
    val list = state.list ?: return Pages.write(state)
    val picked = Column.of(column) ?: return Pages.write(state)
    val next = when (action) {
        "toggle" -> Lists.toggleColumn(state.page, list, picked)
        "left" -> Lists.moveColumn(list, picked, -1)
        "right" -> Lists.moveColumn(list, picked, 1)
        else -> list
    }
    return Pages.write(state.copy(list = next))
}

/** What the page lets a person choose: {styles, sorts, columns, headers}, each [{id, label}]; `columns` also say {least, share}. */
@JsExport
fun pageChoicesJson(pageWire: String, phone: Boolean): String {
    val page = page(pageWire)
    val columns = Lists.columns(page).joinToString(",", "[", "]") { "{\"id\":${jsonQuote(it.wire)},\"label\":${jsonQuote(it.label)},\"least\":${it.least},\"share\":${it.share}}" }
    return "{\"styles\":${words(Lists.styles(page, phone).map { it.wire to it.label })},\"sorts\":${words(Lists.sorts(page).map { it.wire to it.label })}," +
        "\"columns\":$columns,\"headers\":${words(Lists.headers(page).map { it.wire to it.label })}}"
}

@JsExport
fun pageSectionStylesJson(pageWire: String, id: String): String = words(PageLayouts.styles(page(pageWire), id).map { it.wire to it.label })

/** The columns of [columns] that fit in [width] beside a title at least [title] wide. */
@JsExport
fun pageFittingColumns(columns: Array<String>, width: Double, title: Double): Array<String> = Lists.fitting(columns.mapNotNull { Column.of(it) }, width, title).map { it.wire }.toTypedArray()

@JsExport
fun pagesJson(): String = words(Page.entries.map { it.wire to it.label })

@JsExport
fun looksJson(): String = Look.entries.joinToString(",", "[", "]") { "{\"id\":${jsonQuote(it.wire)},\"label\":${jsonQuote(it.label)},\"summary\":${jsonQuote(it.summary)}}" }

@JsExport
fun lookPagesJson(lookWire: String, phone: Boolean): String = Looks.pages(Look.of(lookWire) ?: Look.Standard, phone).joinToString(",", "[", "]") { Pages.write(it) }

private fun states(phone: Boolean, saved: Array<String>) = Page.entries.map { p -> Pages.read(p, phone, saved.firstOrNull { it.startsWith("{\"page\":${jsonQuote(p.wire)}") }) }

/** The look that every page matches, or empty when something was changed by hand. */
@JsExport
fun lookOf(phone: Boolean, savedPages: Array<String>): String = Looks.of(states(phone, savedPages), phone)?.wire ?: ""

@JsExport
fun lookCodeWrite(phone: Boolean, themeJson: String, cardsJson: String, savedPages: Array<String>): String = LookCode.write(themeJson, cardsJson, states(phone, savedPages))

/** {theme, cards, pages: [text]} or empty when the text is not a look code. */
@JsExport
fun lookCodeReadJson(code: String, phone: Boolean): String {
    val parts = LookCode.read(code, phone) ?: return ""
    return "{\"theme\":${parts.theme},\"cards\":${parts.cards},\"pages\":[${parts.pages.joinToString(",") { Pages.write(it) }}]}"
}
