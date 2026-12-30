// What each page shows and how it lists its items, and whether it is locked. One saved text per page (`keepfin-page:<page>`), made whole
// by the shared core. A page about one thing of many (the files of a space) may have choices of its own (`scope`); until it does, it
// follows its kind. The narrow phone layout of the web page keeps its own choices, since a phone shows other shapes.
import {useSyncExternalStore} from 'react'
import {
  allPages,
  isDefaultPage,
  listPage,
  lookNow,
  lookPages,
  readPage,
  resetPage,
  type ListPrefs,
  type LookId,
  type PageId,
  type PageState,
} from '../../shared/core/pages'
import {readPreference, savePreference} from '../prefs'
import {earlierChoices} from './earlierPages'

const MAX_UNDO = 60
type Entry = {state: PageState; undo: PageState[]; redo: PageState[]}
const entries = new Map<string, Entry>()
const listeners = new Set<() => void>()
let version = 0

const keyOf = (page: PageId, phone: boolean, scope?: string) => `keepfin-page${phone ? '-phone' : ''}:${page}${scope ? `:${scope}` : ''}`

/** The pages of one space that were given choices of their own, so "all pages" can reach them too. */
const SCOPES = 'keepfin-page-scopes'
type Scoped = {page: PageId; phone: boolean; scope: string}
let scopes = readPreference<Scoped[]>(SCOPES, [], Array.isArray)
/** Saved once all pages were reset: what earlier versions kept for single spaces no longer counts. */
const FRESH = 'keepfin-page-fresh'
/** Keys of space pages that have nothing of their own: they show what their kind shows, also after that changes. */
const followers = new Set<string>()

function entryOf(page: PageId, phone: boolean, scope?: string): Entry {
  const key = keyOf(page, phone, scope)
  const known = entries.get(key)
  if (known) return known
  if (followers.has(key)) return entryOf(page, phone)
  const saved = readPreference<unknown>(key, undefined) ?? (readPreference(FRESH, false) ? undefined : earlierChoices(page, scope))
  if (scope && !saved) {
    followers.add(key)
    return entryOf(page, phone)
  }
  const entry = {state: readPage(page, phone, saved ?? undefined), undo: [], redo: []}
  entries.set(key, entry)
  return entry
}

function changed() {
  version++
  listeners.forEach((listener) => listener())
}

function put(page: PageId, phone: boolean, scope: string | undefined, next: Entry) {
  const key = keyOf(page, phone, scope)
  entries.set(key, next)
  savePreference(key, next.state)
  if (scope && !scopes.some((entry) => entry.page === page && entry.phone === phone && entry.scope === scope)) {
    scopes = [...scopes, {page, phone, scope}]
    savePreference(SCOPES, scopes)
  }
  changed()
}

/** A space's page goes back to following its kind. */
function forget(page: PageId, phone: boolean, scope: string) {
  const key = keyOf(page, phone, scope)
  entries.delete(key)
  followers.add(key)
  // an empty choice, so what an even earlier version saved is not read again
  savePreference(key, null)
  savePreference(`keepfin-lib-view:${scope}`, null)
  savePreference(`keepfin-lib-sort:${scope}`, null)
  savePreference(`keepfin-lib-density:${scope}`, null)
  scopes = scopes.filter((entry) => !(entry.page === page && entry.phone === phone && entry.scope === scope))
  savePreference(SCOPES, scopes)
  changed()
}

const same = (a: PageState, b: PageState) => JSON.stringify(a) === JSON.stringify(b)

export const getPage = (page: PageId, phone = false, scope?: string) => entryOf(page, phone, scope).state

/** Changes a page; nothing happens while it is locked. */
export function editPage(page: PageId, phone: boolean, scope: string | undefined, edit: (state: PageState) => PageState) {
  const entry = entryOf(page, phone, scope)
  if (entry.state.locked) return
  const state = edit(entry.state)
  if (same(state, entry.state)) return
  put(page, phone, scope, {state, undo: [...entry.undo, entry.state].slice(-MAX_UNDO), redo: []})
}

/** Sorting is using the page, not arranging it, so it works on a locked page too. A space that is sorted gets choices of its own. */
export function sortPage(page: PageId, phone: boolean, scope: string | undefined, change: Pick<Partial<ListPrefs>, 'sort' | 'reverse'>) {
  const entry = entryOf(page, phone, scope)
  put(page, phone, scope, {...entry, state: listPage(entry.state, phone, change)})
}

/** Locking a page also ends its undo list: it is finished. */
export function setPageLocked(page: PageId, phone: boolean, scope: string | undefined, locked: boolean) {
  const entry = entryOf(page, phone, scope)
  if (entry.state.locked !== locked) put(page, phone, scope, {state: {...entry.state, locked}, undo: [], redo: []})
}

/** Steps back or forward through the changes of an unlocked page. */
export function turnPage(page: PageId, phone: boolean, scope: string | undefined, from: 'undo' | 'redo') {
  const entry = entryOf(page, phone, scope)
  const state = entry[from].at(-1)
  if (!state || entry.state.locked) return
  const other = from === 'undo' ? 'redo' : 'undo'
  put(page, phone, scope, {state, [from]: entry[from].slice(0, -1), [other]: [...entry[other], entry.state]} as Entry)
}

export type PageHandle = {
  page: PageId
  phone: boolean
  scope?: string
  state: PageState
  /** How the page lists its items; every page that has a list has this. */
  list: ListPrefs
  /** Nothing to reset: as it came, or a space that follows its kind. */
  isDefault: boolean
  canUndo: boolean
  canRedo: boolean
  edit: (change: (state: PageState) => PageState) => void
  setList: (change: Partial<ListPrefs>) => void
  setSort: (change: Pick<Partial<ListPrefs>, 'sort' | 'reverse'>) => void
  setLocked: (locked: boolean) => void
  undo: () => void
  redo: () => void
  reset: () => void
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const NO_LIST: ListPrefs = {style: 'list', size: 'm', sort: 'order', reverse: false, columns: [], header: 'slim'}

/** One page's choices, kept up to date. */
export function usePage(page: PageId, phone = false, scope?: string): PageHandle {
  const entry = useSyncExternalStore(subscribe, () => entryOf(page, phone, scope))
  const {state} = entry
  const edit = (change: (state: PageState) => PageState) => editPage(page, phone, scope, change)
  return {
    page,
    phone,
    scope,
    state,
    list: state.list ?? NO_LIST,
    isDefault: scope && !entries.has(keyOf(page, phone, scope)) ? true : isDefaultPage(state, phone),
    canUndo: entry.undo.length > 0,
    canRedo: entry.redo.length > 0,
    edit,
    setList: (change) => edit((now) => listPage(now, phone, change)),
    setSort: (change) => sortPage(page, phone, scope, change),
    setLocked: (locked) => setPageLocked(page, phone, scope, locked),
    undo: () => turnPage(page, phone, scope, 'undo'),
    redo: () => turnPage(page, phone, scope, 'redo'),
    reset: () => (scope ? !state.locked && forget(page, phone, scope) : edit((now) => resetPage(now, phone))),
  }
}

/** Every page of the app as it is now (Settings > Appearance). */
export function useAllPages(phone = false): PageState[] {
  useSyncExternalStore(subscribe, () => version)
  return allPages.map(({id}) => getPage(id, phone))
}

/** Shows every page as `pages` has it (a look, or a pasted code). Choices one space had for itself are kept. */
export function setAllPages(pages: readonly PageState[], phone = false) {
  for (const state of pages) {
    const entry = entryOf(state.page, phone)
    put(state.page, phone, undefined, {state: {...state, locked: entry.state.locked}, undo: [], redo: []})
  }
}
export const chooseLook = (look: LookId, phone = false) => setAllPages(lookPages(look, phone), phone)
export const useLookNow = (phone = false) => lookNow(useAllPages(phone), phone)
export function lockAllPages(locked: boolean, phone = false) {
  allPages.forEach(({id}) => setPageLocked(id, phone, undefined, locked))
  for (const entry of scopes) if (entry.phone === phone) setPageLocked(entry.page, phone, entry.scope, locked)
}
/** Every page as it came, the pages of single spaces included. */
export function resetAllPages(phone = false) {
  savePreference(FRESH, true)
  for (const entry of scopes) if (entry.phone === phone) forget(entry.page, phone, entry.scope)
  for (const {id} of allPages) for (const key of [...entries.keys()]) if (key.startsWith(`${keyOf(id, phone)}:`)) entries.delete(key)
  setAllPages(allPages.map(({id}) => readPage(id, phone, undefined)), phone)
}
