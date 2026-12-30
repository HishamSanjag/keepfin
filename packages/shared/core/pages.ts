// Adapter between the shared core and the pages: which sections a page has, how it lists its items, whether it is locked, and the
// ready-made looks. The core makes every saved text whole and decides what each page may show.
import {
  lookCodeReadJson,
  lookCodeWrite,
  lookOf,
  lookPagesJson,
  looksJson,
  pageChoicesJson,
  pageColumnJson,
  pageFittingColumns,
  pageIsDefault,
  pageReadJson,
  pageResetJson,
  pageSectionJson,
  pageSectionStylesJson,
  pagesJson,
} from '../../../build/core-js/keepfin-core.mjs'

export type PageId =
  | 'home' | 'library' | 'search'
  | 'songs' | 'albums' | 'artists' | 'videos' | 'photos' | 'playlists' | 'space' | 'files'
  | 'album' | 'artist' | 'playlist' | 'downloads'
export type SectionStyle = 'row' | 'grid' | 'list' | 'compact' | 'tiles'
export type ItemSize = 's' | 'm' | 'l'
export type ListStyle = 'grid' | 'list' | 'compact' | 'table'
export type SortKey = 'order' | 'added' | 'title' | 'artist' | 'album' | 'year' | 'count' | 'duration' | 'size' | 'plays'
export type ColumnId = 'artist' | 'album' | 'channel' | 'added' | 'plays' | 'quality' | 'year' | 'genre' | 'source' | 'size' | 'length'
export type HeaderStyle = 'banner' | 'side' | 'slim'
export type SectionPref = {id: string; visible: boolean; style: SectionStyle; size: ItemSize}
export type ListPrefs = {style: ListStyle; size: ItemSize; sort: SortKey; reverse: boolean; columns: ColumnId[]; header: HeaderStyle}
/** One page as the person has it. A locked page changes only after it is unlocked; sorting and filtering always work. */
export type PageState = {page: PageId; locked: boolean; sections: SectionPref[]; list?: ListPrefs}
export type Choice<T extends string> = {id: T; label: string}
export type PageChoices = {
  styles: Choice<ListStyle>[]
  sorts: Choice<SortKey>[]
  columns: (Choice<ColumnId> & {least: number; share: number})[]
  headers: Choice<HeaderStyle>[]
}
export type LookId = 'standard' | 'music' | 'video' | 'compact'
export type Look = Choice<LookId> & {summary: string}

const parse = (json: string): PageState => {
  const page = JSON.parse(json) as PageState
  return {...page, sections: page.sections ?? []}
}
const text = (state: PageState) => JSON.stringify(state)

/** The saved page made whole; `undefined` gives the default, which is locked. */
export const readPage = (page: PageId, phone: boolean, saved: unknown): PageState => parse(pageReadJson(page, phone, saved === undefined ? '' : JSON.stringify(saved)))
export const isDefaultPage = (state: PageState, phone: boolean): boolean => pageIsDefault(state.page, phone, text(state))
/** Everything back to its default; the lock stays as it is. */
export const resetPage = (state: PageState, phone: boolean): PageState => parse(pageResetJson(state.page, phone, text(state)))

const section = (state: PageState, phone: boolean, action: string, id: string, value = '') => parse(pageSectionJson(state.page, phone, text(state), action, id, value))
export const toggleSection = (state: PageState, phone: boolean, id: string) => section(state, phone, 'toggle', id)
export const styleSection = (state: PageState, phone: boolean, id: string, style: SectionStyle) => section(state, phone, 'style', id, style)
export const sizeSection = (state: PageState, phone: boolean, id: string, size: ItemSize) => section(state, phone, 'size', id, size)
export const moveSection = (state: PageState, phone: boolean, id: string, target: string, after: boolean) => section(state, phone, after ? 'after' : 'before', id, target)
export const stepSection = (state: PageState, phone: boolean, id: string, delta: -1 | 1) => section(state, phone, 'step', id, String(delta))
/** Adds or takes away a section made from something of the person's own (`playlist:<id>`, `space:<id>`, `artist:<key>`...). */
export const addSection = (state: PageState, phone: boolean, id: string) => section(state, phone, 'add', id)
export const removeSection = (state: PageState, phone: boolean, id: string) => section(state, phone, 'remove', id)

export const toggleColumn = (state: PageState, phone: boolean, column: ColumnId) => parse(pageColumnJson(state.page, phone, text(state), 'toggle', column))
export const moveColumn = (state: PageState, phone: boolean, column: ColumnId, delta: -1 | 1) => parse(pageColumnJson(state.page, phone, text(state), delta < 0 ? 'left' : 'right', column))
/** Changes how the page lists its items; a choice it does not have falls back to its default. */
export const listPage = (state: PageState, phone: boolean, change: Partial<ListPrefs>): PageState => (state.list ? parse(pageReadJson(state.page, phone, text({...state, list: {...state.list, ...change}}))) : state)

/** The columns that fit in `width` beside a title at least `title` wide. */
export const fittingColumns = (columns: readonly ColumnId[], width: number, title: number): ColumnId[] => pageFittingColumns([...columns], width, title) as ColumnId[]

const remember = <T>(make: (key: string) => T) => {
  const known = new Map<string, T>()
  return (key: string) => known.get(key) ?? known.set(key, make(key)).get(key)!
}
const choices = remember((key) => JSON.parse(pageChoicesJson(key.slice(1), key[0] === 'p')) as PageChoices)
export const pageChoices = (page: PageId, phone: boolean): PageChoices => choices((phone ? 'p' : 'w') + page)
const styles = remember((key) => {
  const [page, id] = JSON.parse(key) as [string, string]
  return JSON.parse(pageSectionStylesJson(page, id)) as Choice<SectionStyle>[]
})
/** The ways a section can show; one or none means there is nothing to choose. */
export const sectionStyles = (page: PageId, id: string): Choice<SectionStyle>[] => styles(JSON.stringify([page, id]))

export const isOwnSection = (id: string) => id.includes(':')
export const allPages = JSON.parse(pagesJson()) as Choice<PageId>[]
export const looks = JSON.parse(looksJson()) as Look[]
export const lookPages = (look: LookId, phone: boolean): PageState[] => (JSON.parse(lookPagesJson(look, phone)) as PageState[]).map((page) => ({...page, sections: page.sections ?? []}))
/** The look every page matches, or undefined when something was changed by hand. */
export const lookNow = (pages: readonly PageState[], phone: boolean): LookId | undefined => (lookOf(phone, pages.map(text)) as LookId | '') || undefined

/** A whole look as one line of text; the person's own playlists and spaces are never part of it. */
export const writeLookCode = (phone: boolean, theme: unknown, cards: unknown, pages: readonly PageState[]): string => lookCodeWrite(phone, JSON.stringify(theme), JSON.stringify(cards), pages.map(text))
export function readLookCode(code: string, phone: boolean): {theme: unknown; cards: unknown; pages: PageState[]} | undefined {
  const json = lookCodeReadJson(code, phone)
  if (!json) return undefined
  const read = JSON.parse(json) as {theme: unknown; cards: unknown; pages: PageState[]}
  return {...read, pages: read.pages.map((page) => ({...page, sections: page.sections ?? []}))}
}
