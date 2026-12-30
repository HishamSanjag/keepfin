// Adapter between the shared core and card sizes. The core turns a page's width and the person's Card size into one size per kind of card.
import {cardPrefsReadJson, layoutCardFit, layoutCardSize} from '../../../build/core-js/keepfin-core.mjs'

export type CardKind = 'video' | 'square' | 'round' | 'mix' | 'photo' | 'tile'
export type CardText = 'full' | 'title' | 'none'
export type CardPrefs = {scale: number; text: CardText}

export const CARD_KINDS: readonly CardKind[] = ['video', 'square', 'round', 'mix', 'photo', 'tile']
export const MIN_CARD_SCALE = 0.8
export const MAX_CARD_SCALE = 1.25

/** A card's size on a page `pageWidth` px wide (a photo's row height, every other kind's width); `size` is that of its section or list. */
export const cardSize = (kind: CardKind, pageWidth: number, scale: number, size: 's' | 'm' | 'l' = 'm'): number => layoutCardSize(kind, pageWidth, scale, size)
/** How many cards about `card` px wide stand beside each other on a page, and their width: each gives or takes at most a twentieth. */
export const fitCards = (pageWidth: number, card: number, gap: number): {columns: number; width: number} => {
  const [columns, width] = layoutCardFit(pageWidth, card, gap)
  return {columns, width}
}
export const readCardPrefs = (saved: unknown): CardPrefs => JSON.parse(cardPrefsReadJson(saved === undefined ? '' : JSON.stringify(saved))) as CardPrefs
