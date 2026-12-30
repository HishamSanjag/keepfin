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

function entryOf(page: PageId, phone: boolean, scope?: string): Entry {
  const key = keyOf(page, phone, scope)
  const known = entries.get(key)
  if (known) return known
  const saved = readPreference<unknown>(key, undefined) ?? earlierChoices(page, scope) ?? (scope ? readPreference<unknown>(keyOf(page, phone), undefined) : undefined)
  const entry = {state: readPage(page, phone, saved), undo: [], redo: []}
  entries.set(key, entry)
  return entry
}

function put(page: PageId, phone: boolean, scope: string | undefined, next: Entry) {
  const key = keyOf(page, phone, scope)
  entries.set(key, next)
  savePreference(key, next.state)
  version++
  listeners.forEach((listener) => listener())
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

/** Sorting is using the page, not arranging it, so it works on a locked page too. */
export function sortPage(page: PageId, phone: boolean, scope: string | undefined, change: Pick<Partial<ListPrefs>, 'sort' | 'reverse'>) {
  const entry = entryOf(page, phone, scope)
  put(page, phone, scope, {...entry, state: listPage(entry.state, phone, change)})
}

/** Locking a page also ends its undo list: it is finished. */
export function setPageLocked(page: PageId, phone: boolean, scope: string | undefined, locked: boolean) {
  const entry = entryOf(page, phone, scope)
  if (entry.state.locked !== locked) put(page, phone, scope, {state: {...entry.state, locked}, undo: [], redo: []})
}

function turn(page: PageId, phone: boolean, scope: string | undefined, from: 'undo' | 'redo') {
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
    isDefault: isDefaultPage(state, phone),
    canUndo: entry.undo.length > 0,
    canRedo: entry.redo.length > 0,
    edit,
    setList: (change) => edit((now) => listPage(now, phone, change)),
    setSort: (change) => sortPage(page, phone, scope, change),
    setLocked: (locked) => setPageLocked(page, phone, scope, locked),
    undo: () => turn(page, phone, scope, 'undo'),
    redo: () => turn(page, phone, scope, 'redo'),
    reset: () => edit((now) => resetPage(now, phone)),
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
export const lockAllPages = (locked: boolean, phone = false) => allPages.forEach(({id}) => setPageLocked(id, phone, undefined, locked))
