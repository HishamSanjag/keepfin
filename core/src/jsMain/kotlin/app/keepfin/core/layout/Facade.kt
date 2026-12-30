@file:OptIn(ExperimentalJsExport::class)

package app.keepfin.core.layout

// The JavaScript surface of card sizes (see packages/shared/core/layout.ts): saved JSON text in, JSON text out.

/** [size]: s, m or l, the items of one section or list. */
@JsExport
fun layoutCardSize(kind: String, pageWidth: Double, scale: Double, size: String): Double = CardSizes.size(CardKind.of(kind) ?: CardKind.Square, pageWidth, scale, ItemSize.of(size))

/** [columns, width]: how cards about [card] wide stand on a page. */
@JsExport
fun layoutCardFit(pageWidth: Double, card: Double, gap: Double): Array<Double> = CardSizes.fit(pageWidth, card, gap).let { arrayOf(it.columns.toDouble(), it.width) }

/** {scale, text}, clamped and defaulted. */
@JsExport
fun cardPrefsReadJson(savedJson: String): String = LayoutJson.writeCardPrefs(LayoutJson.readCardPrefs(savedJson))
