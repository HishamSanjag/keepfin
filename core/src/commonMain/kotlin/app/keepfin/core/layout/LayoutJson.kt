package app.keepfin.core.layout

import app.keepfin.core.json.JsonArray
import app.keepfin.core.json.JsonBool
import app.keepfin.core.json.JsonNumber
import app.keepfin.core.json.JsonObject
import app.keepfin.core.json.JsonString
import app.keepfin.core.json.JsonValue
import app.keepfin.core.json.jsonQuote
import app.keepfin.core.json.parseJson
import app.keepfin.core.json.stringifyJson

// The saved form of page layouts and card prefs, the same text on both apps. Anything unreadable falls back to the defaults.

object LayoutJson {
    internal fun JsonValue?.field(name: String): JsonValue? = (this as? JsonObject)?.members?.get(name)
    internal fun JsonValue?.str(): String? = (this as? JsonString)?.value

    internal fun read(text: String?): JsonValue? = if (text.isNullOrBlank()) null else runCatching { parseJson(text) }.getOrNull()

    fun readLayout(page: Page, text: String?): PageLayout = layoutOf(page, read(text))

    internal fun layoutOf(page: Page, value: JsonValue?): PageLayout {
        val sections = (value.field("sections") as? JsonArray)?.items?.mapNotNull { v ->
            val id = v.field("id").str() ?: return@mapNotNull null
            val size = v.field("size").str()
            // before sizes existed these three had one look, saved under a name that now means another
            val style = SectionStyle.of(v.field("style").str())?.takeIf { size != null || id !in ONE_LOOK } ?: PageLayouts.styles(page, id).firstOrNull()
            SectionPref(id, (v.field("visible") as? JsonBool)?.value ?: true, style ?: SectionStyle.Row, ItemSize.of(size))
        }
        return PageLayouts.normalize(page, sections)
    }
    private val ONE_LOOK = setOf("downloading", "jump-back-in", "spaces", "new-releases")

    fun writeLayout(layout: PageLayout): String = "{\"page\":${jsonQuote(layout.page.wire)},${writeSections(layout)}}"

    internal fun writeSections(layout: PageLayout): String =
        layout.sections.joinToString(",", "\"sections\":[", "]") {
            "{\"id\":${jsonQuote(it.id)},\"visible\":${it.visible},\"style\":${jsonQuote(it.style.wire)},\"size\":${jsonQuote(it.size.wire)}}"
        }

    /** A value back as text; nothing gives an empty object. */
    internal fun text(value: JsonValue?): String = if (value == null) "{}" else stringifyJson(value)

    fun readCardPrefs(text: String?): CardPrefs {
        val value = read(text)
        val scale = (value.field("scale") as? JsonNumber)?.value ?: 1.0
        return CardPrefs(CardSizes.clampScale(scale), CardText.of(value.field("text").str()))
    }

    fun writeCardPrefs(prefs: CardPrefs): String = "{\"scale\":${prefs.scale},\"text\":${jsonQuote(prefs.text.wire)}}"
}
