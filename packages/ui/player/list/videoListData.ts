// What the player's video list shows, built from library items. Pure: no React, no engine.
import type {LibraryItem} from '../../../shared/library'
import type {ListSections} from '../videoPrefs'

export const SECTION_LIMIT = 12

export type SectionKey = keyof ListSections
export type ListEntry = {
  id: string
  title: string
  /** Seconds, when known. */
  duration?: number
  /** 1-based place in "This list". */
  number?: number
  /** Watched share 0–1 when the library knows a resume position. */
  progress: number
  state?: 'playing' | 'watched' | 'next'
  /** A short second line: the channel, or how far along. */
  note: string
  hasArt: boolean
  space: string
}
export type ListSection = {key: SectionKey; title: string; entries: ListEntry[]}

type Source = Pick<LibraryItem, 'id' | 'title' | 'kind' | 'space' | 'hasArt'> & Partial<LibraryItem>

const sameName = (a: string | undefined, b: string | undefined) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase()

/** The list's own name: the folder it came from, or "This list". */
export function listName(item: Pick<LibraryItem, 'folder'> | undefined, contextLength: number): string {
  const folder = item?.folder?.split('/').filter(Boolean).pop()
  return contextLength <= 1 && folder ? folder : 'This list'
}

export function progressOf(item: Pick<LibraryItem, 'position' | 'duration' | 'watched'>): number {
  if (!item.position || item.position <= 0 || !item.duration || item.duration <= 0 || item.watched) return 0
  return Math.min(1, item.position / item.duration)
}

function entry(item: Source, extra: Partial<ListEntry> = {}): ListEntry {
  return {id: item.id, title: item.title, duration: item.duration, progress: progressOf(item), note: item.artist || '', hasArt: !!item.hasArt, space: item.space, ...extra}
}

const playable = (item: Source) => item.kind === 'video' && !item.missing

export type BuildInput = {
  /** Ids Next and Previous walk, in order. */
  list: readonly string[]
  currentId: string
  nextId?: string
  name: string
  byId: (id: string) => Source | undefined
  /** Every library item (videos are picked from it for the "More" sections). */
  all: readonly Source[]
  sections: ListSections
}

/** The sections to show, in order; empty ones are left out. */
export function buildVideoList(input: BuildInput): ListSection[] {
  const {list, currentId, nextId, name, byId, all, sections} = input
  const current = byId(currentId)
  const out: ListSection[] = []
  if (sections.thisList) {
    const entries: ListEntry[] = []
    list.forEach((id, index) => {
      const item = byId(id)
      if (!item || (id !== currentId && !playable(item))) return
      const state = id === currentId ? 'playing' : item.watched ? 'watched' : id === nextId ? 'next' : undefined
      entries.push(entry(item, {number: index + 1, state}))
    })
    if (entries.length > 1 || (entries.length === 1 && entries[0].id !== currentId)) out.push({key: 'thisList', title: name, entries})
  }
  const others = all.filter((item) => item.id !== currentId && playable(item))
  const cap = (items: Source[], note?: (item: Source) => string) =>
    items.slice(0, SECTION_LIMIT).map((item) => entry(item, note ? {note: note(item)} : {}))
  if (sections.continue) {
    const items = others.filter((item) => (item.position ?? 0) > 0 && !item.watched).sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
    if (items.length) out.push({key: 'continue', title: 'Continue watching', entries: cap(items, (item) => item.artist || '')})
  }
  if (sections.sameChannel && sameName(current?.artist, current?.artist)) {
    const items = others.filter((item) => sameName(item.artist, current?.artist)).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    if (items.length) out.push({key: 'sameChannel', title: 'Same channel', entries: cap(items)})
  }
  if (sections.recent) {
    const items = [...others].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    if (items.length) out.push({key: 'recent', title: 'Recently added', entries: cap(items, (item) => item.artist || '')})
  }
  return out
}

/** "3 of 8" style words for a row's state. */
export const stateWords = (state: ListEntry['state']) => (state === 'playing' ? 'Playing' : state === 'watched' ? 'Watched' : state === 'next' ? 'Next' : '')
