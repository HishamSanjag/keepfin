// One page's choices said in words, for the list of pages in Settings > Appearance. Pure.
import {isDefaultPage, pageChoices, type ItemSize, type PageState, type SortKey} from '../../../shared/core/pages'

const sizes: Record<ItemSize, string> = {s: 'small', m: 'medium', l: 'large'}
const sorts: Record<SortKey, string> = {
  order: 'in its own order',
  added: 'newest first',
  title: 'by title',
  artist: 'by artist',
  album: 'by album',
  year: 'newest release first',
  count: 'most items first',
  duration: 'longest first',
  size: 'largest first',
  plays: 'most played first',
}

export function pageSummary(state: PageState, phone: boolean): string {
  const parts: string[] = []
  const shown = state.sections.filter((section) => section.visible).length
  const hidden = state.sections.length - shown
  if (state.sections.length) parts.push(`${shown} ${shown === 1 ? 'section' : 'sections'}${hidden ? `, ${hidden} hidden` : ''}`)
  if (state.list) {
    const {style, size, sort, reverse} = state.list
    const name = pageChoices(state.page, phone).styles.find((choice) => choice.id === style)?.label ?? style
    parts.push(`${name}, ${sizes[size]}, ${sorts[sort]}${reverse ? ', reversed' : ''}`)
  }
  return parts.join('; ')
}

/** Unlocking a page is not a change of it. */
export const isChangedPage = (state: PageState, phone: boolean) => !isDefaultPage({...state, locked: true}, phone)
