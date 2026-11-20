// What one person sees and changes in the library: the owner's index itself, or (on a Keepfin Server) a person's own
// favorites, plays, resume points and playlists laid over the shared items. An overlay never writes the index or the store.
import {randomUUID} from 'node:crypto'
import type {LibraryBatchPush, LibraryDeltaPush} from '../../shared/contracts.js'
import {isDeviceId, type Collection, type LibraryItem, type LibrarySnapshot} from '../../shared/library.js'
import type {LibraryIndex} from './index.js'
import {cleanCollectionName, knownCollectionIds} from './parts/collections.js'
import {unrestricted, type LibraryVisibility} from './visibility.js'

export type ItemOverlay = {favorite: boolean; plays: number; lastPlayedAt?: number; position?: number; watched?: boolean}

export type PlaybackReportLike = {position?: number; finished?: boolean; at: number; kind?: string; duration?: number}

/** The part of a person's stored state the overlay uses (apps/server's PersonState fits it). */
export interface PersonStateLike {
  setFavorite(id: string, on: boolean): void
  favoriteIds(): string[]
  recordPlayback(id: string, report: PlaybackReportLike): void
  overlay(id: string): ItemOverlay
  playlists(): Collection[]
  savePlaylist(list: Collection): void
  deletePlaylist(id: string): void
  addToPlaylist(id: string, ids: string[], at?: number): void
  removeFromPlaylist(id: string, ids: string[]): void
  reorderPlaylist(id: string, ids: string[]): void
  /** An item moves into someone else's library: what this person's own library said about it becomes theirs in the state file. */
  adoptOverlay?(id: string, fields: Partial<ItemOverlay>): void
  /** The item is in this person's library now: what the state file said about it is dropped. */
  dropOverlay?(id: string): void
  /** Writes the state file now. */
  flush?(): void
}

export type PersonView = {
  /** True when answers must be personalized (a person other than the owner). */
  readonly personal: boolean
  /** True for the person whose songs from this PC the library holds (a personal view still shows them). */
  readonly device?: boolean
  /** What this person sees of the shared library (everything, for the owner). */
  readonly visibility: LibraryVisibility
  setFavorite(ids: unknown, on: unknown): void
  recordPlayback(id: unknown, position: unknown, finished: unknown): void
  favoriteIds(): string[]
  /** The person's fields for an item in the library, or undefined when it is not there. */
  itemOverlay(id: string): ItemOverlay | undefined
  ownPlaylists(): Collection[]
  /** The playlist this view can change; throws when there is none. */
  collection(id: unknown): Collection
  /** A collection as it is shown or exported (the owner's playlists also hold this device's songs). */
  shown(id: unknown): Collection
  saveCollection(input: {id?: string; name: string; itemIds?: string[]; space?: string}): Collection
  deleteCollection(id: unknown): void
  restoreCollection(saved: Collection): void
  addToCollection(id: unknown, ids: unknown): Collection
  removeFromCollection(id: unknown, ids: unknown): Collection
  reorderCollection(id: unknown, ids: unknown): Collection
  markOpened(id: unknown): void
}

/** The primary person: every call is the index's own, unchanged (what they may see of other people's spaces is [visibility]). */
export function primaryView(index: LibraryIndex, visibility: LibraryVisibility = unrestricted): PersonView {
  /** A downloaded collection the primary person cannot see (it is in someone else's space) answers as if it were gone. */
  const seen = (found: Collection): Collection => {
    if (!visibility.restricted || found.kind === 'own') return found
    const shown = visibility.collection(found)
    if (!shown) throw new Error('That collection no longer exists.')
    return shown
  }
  return {
    personal: false,
    visibility,
    setFavorite: (ids, on) => index.setFavorite(ids, on),
    recordPlayback: (id, position, finished) => index.recordPlayback(id, position, finished),
    favoriteIds: () => [...index.snapshot().items].filter((item) => item.favorite).map((item) => item.id),
    itemOverlay(id) {
      const entry = index.lookup(id)
      return entry && {favorite: entry.favorite ?? false, plays: entry.plays ?? 0, lastPlayedAt: entry.lastPlayedAt, position: entry.position, watched: entry.watched}
    },
    ownPlaylists: () => index.snapshot().collections.filter((collection) => collection.kind === 'own'),
    collection: (id) => seen(index.collection(id)),
    shown: (id) => index.withDevice(seen(index.collection(id))),
    saveCollection(input) {
      const saved = index.saveCollection(input)
      if (Array.isArray(input.itemIds)) index.device.replacePlaylist(saved.id, input.itemIds.filter(isDeviceId))
      return index.withDevice(saved)
    },
    deleteCollection: (id) => index.deleteCollection(id),
    restoreCollection: (saved) => void index.restoreCollection(saved),
    addToCollection(id, ids) {
      index.collection(id)
      index.device.addToPlaylist(id as string, ids)
      return index.withDevice(index.addToCollection(id, ids))
    },
    removeFromCollection(id, ids) {
      index.collection(id)
      index.device.removeFromPlaylist(id as string, ids)
      return index.withDevice(index.removeFromCollection(id, ids))
    },
    reorderCollection(id, ids) {
      index.collection(id)
      index.device.reorderPlaylist(id as string, ids)
      return index.withDevice(index.reorderCollection(id, ids))
    },
    markOpened: (id) => index.markOpened(id),
  }
}

const DEVICE_REFUSAL = 'Songs from this device stay with its owner.'
const refuseDevice = (ids: readonly unknown[]) => {
  if (ids.some(isDeviceId)) throw new Error(DEVICE_REFUSAL)
}
const listOf = (ids: unknown): unknown[] => (Array.isArray(ids) ? ids : [ids])

/** A person on a Keepfin Server: items are the shared library's, everything personal is the person's own state. */
export function overlayView(index: LibraryIndex, state: PersonStateLike, now: () => number = Date.now, visibility: LibraryVisibility = unrestricted): PersonView {
  const exists = (id: string) => !!index.lookup(id) && visibility.seesId(id)
  /** An item the person may see; a hidden one answers like an unknown one. */
  const item = (id: unknown) => {
    const entry = index.item(id)
    if (!visibility.sees(entry)) throw new Error('That item is no longer in your library.')
    return entry
  }
  const known = (ids: unknown) => {
    refuseDevice(listOf(ids))
    return knownCollectionIds(ids, exists)
  }
  const own = (id: unknown): Collection => {
    const list = typeof id === 'string' ? state.playlists().find((entry) => entry.id === id) : undefined
    if (!list) throw new Error('That collection no longer exists.')
    return list
  }
  return {
    personal: true,
    visibility,
    setFavorite(ids, on) {
      if (typeof on !== 'boolean') throw new Error('Choose whether to add or remove the favorite.')
      const list = listOf(ids)
      refuseDevice(list)
      const entries = list.map(item)
      for (const entry of entries) state.setFavorite(entry.id, on)
    },
    recordPlayback(id, position, finished) {
      refuseDevice([id])
      const entry = item(id)
      const at = typeof position === 'number' && Number.isFinite(position) ? position : undefined
      state.recordPlayback(entry.id, {position: at, finished: finished === true, at: now(), kind: entry.kind, duration: entry.duration})
    },
    favoriteIds: () => state.favoriteIds().filter(exists),
    itemOverlay: (id) => (exists(id) ? state.overlay(id) : undefined),
    ownPlaylists: () => state.playlists(),
    collection: own,
    shown(id) {
      if (typeof id === 'string' && state.playlists().some((entry) => entry.id === id)) return own(id)
      const shared = index.collection(id)
      const shown = shared.kind === 'own' ? undefined : visibility.collection(shared)
      if (!shown) throw new Error('That collection no longer exists.')
      return shown
    },
    saveCollection(input) {
      const name = cleanCollectionName(input.name)
      const at = now()
      if (input.id) {
        const existing = own(input.id)
        const itemIds = input.itemIds === undefined ? existing.itemIds : known(input.itemIds)
        state.savePlaylist({...existing, name, itemIds, updatedAt: at})
        return own(input.id)
      }
      const wanted = index.space(input.space)
      const space = (wanted && visibility.seesSpace(wanted.id) ? wanted.id : undefined) ?? index.spaces().find((one) => visibility.seesSpace(one.id))?.id ?? 'music'
      const itemIds = input.itemIds === undefined ? [] : known(input.itemIds)
      const list: Collection = {id: randomUUID(), name, kind: 'own', space, itemIds, seen: [], createdAt: at, updatedAt: at}
      state.savePlaylist(list)
      return own(list.id)
    },
    deleteCollection(id) {
      own(id)
      state.deletePlaylist(id as string)
    },
    restoreCollection(saved) {
      if (state.playlists().some((entry) => entry.id === saved.id)) throw new Error('That collection is already back.')
      state.savePlaylist({...structuredClone(saved), itemIds: saved.itemIds.filter(exists), updatedAt: now()})
    },
    addToCollection(id, ids) {
      own(id)
      state.addToPlaylist(id as string, known(ids))
      return own(id)
    },
    removeFromCollection(id, ids) {
      own(id)
      state.removeFromPlaylist(id as string, known(ids))
      return own(id)
    },
    reorderCollection(id, ids) {
      own(id)
      state.reorderPlaylist(id as string, known(ids))
      return own(id)
    },
    // "new" markers belong to shared downloaded collections; a playlist of one's own has none
    markOpened: () => undefined,
  }
}

/** The item as one person sees it: the owner's favorite, plays and resume point give way to the person's own. */
export function personalizeItem(item: LibraryItem, overlay: ItemOverlay | undefined): LibraryItem {
  const {favorite: _favorite, plays: _plays, lastPlayedAt: _last, position: _position, watched: _watched, ...rest} = item
  const mine: LibraryItem = {...rest}
  if (overlay?.favorite) mine.favorite = true
  if (overlay?.plays) mine.plays = overlay.plays
  if (overlay?.lastPlayedAt !== undefined) mine.lastPlayedAt = overlay.lastPlayedAt
  if (overlay?.position !== undefined) mine.position = overlay.position
  if (overlay?.watched) mine.watched = true
  return mine
}

/**
 * The downloaded collections the person can see plus their own playlists. A person's view keeps nobody else's playlists; the primary
 * person's view ([keepsOwn]) keeps the index's own playlists, with only the items they can see.
 */
export function personalizeCollections(shared: readonly Collection[], own: readonly Collection[], visibility: LibraryVisibility = unrestricted, keepsOwn = false): Collection[] {
  const downloaded = shared.flatMap((collection) => (collection.kind === 'own' ? (keepsOwn ? [collection] : []) : (visibility.collection(collection) ?? [])))
  return [...downloaded, ...own]
}

/** Songs from Music on this PC are the primary person's: a person's view never lists them. */
const keeps = (item: LibraryItem, view: PersonView) => (!view.personal || view.device || !isDeviceId(item.id)) && view.visibility.sees(item)

const itemsFor = (items: readonly LibraryItem[], view: PersonView) => items.filter((item) => keeps(item, view)).map((item) => (view.personal ? personalizeItem(item, view.itemOverlay(item.id)) : item))

const metaFor = <M extends {deviceMusic?: unknown; problems?: {space: string}[]}>(meta: M | undefined, view: PersonView): M | undefined => {
  if (!meta) return meta
  const out = {...meta}
  if (view.personal && !view.device) delete out.deviceMusic
  if (out.problems) out.problems = out.problems.filter((problem) => view.visibility.seesSpace(problem.space))
  return out
}

/** A library snapshot, delta or batch as the view's person should receive it; the owner's own are returned as they are. */
export function personalizeLibrary<T extends LibrarySnapshot | LibraryDeltaPush | LibraryBatchPush>(value: T, view: PersonView): T {
  if (!view.personal && !view.visibility.restricted) return value
  const kind = 'type' in value ? value.type : 'snapshot'
  if (kind === 'libraryDelta') {
    const delta = value as LibraryDeltaPush
    const out: LibraryDeltaPush = {...delta, meta: metaFor(delta.meta, view)}
    if (delta.items) {
      out.items = itemsFor(delta.items, view)
      // an item that moved out of the person's sight is dropped from their view; its id says nothing else
      const gone = delta.items.filter((item) => !keeps(item, view) && (!view.personal || view.device || !isDeviceId(item.id))).map((item) => item.id)
      if (gone.length) out.removedItems = [...(delta.removedItems ?? []), ...gone]
    }
    if (delta.collections) out.collections = personalizeCollections(delta.collections, [], view.visibility, !view.personal)
    return out as T
  }
  if (kind === 'libraryBatch') {
    const batch = value as LibraryBatchPush
    const out: LibraryBatchPush = {...batch, items: itemsFor(batch.items, view), meta: metaFor(batch.meta, view)}
    if (batch.collections) out.collections = personalizeCollections(batch.collections, view.personal ? view.ownPlaylists() : [], view.visibility, !view.personal)
    return out as T
  }
  const snapshot = value as LibrarySnapshot
  const out: LibrarySnapshot = {...snapshot, items: itemsFor(snapshot.items, view), deviceMusic: view.personal && !view.device ? undefined : snapshot.deviceMusic, problems: snapshot.problems.filter((problem) => view.visibility.seesSpace(problem.space))}
  // a batched answer carries no collections: the first batch brings them
  if (!snapshot.batched) out.collections = personalizeCollections(snapshot.collections, view.personal ? view.ownPlaylists() : [], view.visibility, !view.personal)
  return out as T
}
