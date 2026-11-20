// What a person sees and changes on a server where everyone has a library of their own (dev-docs/plans/SERVER-MODE-SPEC.md 1.2).
// A thing kept in the person's own library is read and changed through the index (so it is stored in their library). Anything
// of someone else's that is shared with them keeps the person's favorites, plays and playlists in their own state file.
import {isDeviceId, type Collection} from '../../shared/library.js'
import type {LibraryEntry, LibraryIndex} from './index.js'
import {overlayView, primaryView, type ItemOverlay, type PersonStateLike, type PersonView} from './personView.js'
import {unrestricted, type LibraryVisibility} from './visibility.js'

/** Whose library things belong in, for one person (the host binds it to the partition). */
export type Ownership = {
  mine(entry: LibraryEntry): boolean
  mineList(list: Collection): boolean
  mineSpace(spaceId: string): boolean
  /** A playlist this person just made: it goes into their library. */
  adopt(id: string): void
  /** The first owner: songs from this PC stay with them. */
  device: boolean
}

const listOf = (ids: unknown): unknown[] => (Array.isArray(ids) ? ids : [ids])
const refuseDevice = (ids: readonly unknown[]) => {
  if (ids.some(isDeviceId)) throw new Error('Songs from this device stay with its owner.')
}

export function hybridView(index: LibraryIndex, state: PersonStateLike, own: Ownership, now: () => number = Date.now, visibility: LibraryVisibility = unrestricted): PersonView {
  const overlay = overlayView(index, state, now, visibility)
  const direct = primaryView(index, visibility)
  const isMine = (entry: LibraryEntry) => (isDeviceId(entry.id) ? own.device : own.mine(entry))
  const exists = (id: string) => !!index.lookup(id) && visibility.seesId(id)
  const item = (id: unknown): LibraryEntry => {
    const entry = index.item(id)
    if (!visibility.sees(entry)) throw new Error('That item is no longer in your library.')
    return entry
  }
  const kept = (ids: unknown) => {
    if (!own.device) refuseDevice(listOf(ids))
  }
  const legacy = (id: unknown) => typeof id === 'string' && state.playlists().some((list) => list.id === id)
  /** A playlist of the person's that lives in the index (their library); an older one in their state file answers false. */
  const heldHere = (id: unknown): boolean => {
    if (typeof id !== 'string' || legacy(id)) return false
    const list = index.collectionList().find((one) => one.id === id)
    return !!list && list.kind === 'own' && own.mineList(list)
  }
  /** Where a new playlist goes: a space the person owns (so it is theirs again after a restart), else one they can see. */
  const spaceFor = (wanted: string | undefined) => {
    const chosen = index.space(wanted)
    if (chosen && own.mineSpace(chosen.id) && visibility.seesSpace(chosen.id)) return chosen.id
    return index.spaces().find((space) => own.mineSpace(space.id))?.id ?? index.spaces().find((space) => visibility.seesSpace(space.id))?.id ?? 'music'
  }
  const route = <T>(id: unknown, inIndex: () => T, inState: () => T): T => (heldHere(id) ? inIndex() : inState())

  return {
    personal: true,
    device: own.device,
    visibility,
    setFavorite(ids, on) {
      if (typeof on !== 'boolean') throw new Error('Choose whether to add or remove the favorite.')
      const list = listOf(ids)
      kept(list)
      const entries = list.map(item)
      const mine = entries.filter(isMine).map((entry) => entry.id)
      if (mine.length) index.setFavorite(mine, on)
      // a favorite kept in the state file before libraries were split goes when it is taken off
      for (const entry of entries) if (!isMine(entry) || !on) state.setFavorite(entry.id, on)
    },
    recordPlayback(id, position, finished) {
      kept([id])
      const entry = item(id)
      if (isMine(entry)) return index.recordPlayback(id, position, finished)
      const at = typeof position === 'number' && Number.isFinite(position) ? position : undefined
      state.recordPlayback(entry.id, {position: at, finished: finished === true, at: now(), kind: entry.kind, duration: entry.duration})
    },
    favoriteIds() {
      const mine = index.all().filter((entry) => isMine(entry) && entry.favorite && visibility.sees(entry)).map((entry) => entry.id)
      return [...new Set([...mine, ...state.favoriteIds().filter(exists)])]
    },
    itemOverlay(id): ItemOverlay | undefined {
      const entry = index.lookup(id)
      if (!entry || !visibility.seesId(id)) return undefined
      const saved = state.overlay(id)
      if (!isMine(entry)) return saved
      return {
        favorite: !!entry.favorite || saved.favorite,
        plays: entry.plays || saved.plays,
        lastPlayedAt: entry.lastPlayedAt ?? saved.lastPlayedAt,
        position: entry.position ?? saved.position,
        watched: entry.watched ?? saved.watched,
      }
    },
    ownPlaylists() {
      const mine = index.collectionList().filter((list) => list.kind === 'own' && own.mineList(list) && !legacy(list.id))
      return [...mine, ...state.playlists()]
    },
    collection: (id) => route(id, () => direct.collection(id), () => overlay.collection(id)),
    shown: (id) => route(id, () => direct.shown(id), () => (own.device ? index.withDevice(overlay.shown(id)) : overlay.shown(id))),
    saveCollection(input) {
      if (input.itemIds) kept(input.itemIds)
      if (input.id) return route(input.id, () => direct.saveCollection(input), () => overlay.saveCollection(input))
      const saved = direct.saveCollection({...input, space: spaceFor(input.space)})
      own.adopt(saved.id)
      return saved
    },
    deleteCollection: (id) => route(id, () => direct.deleteCollection(id), () => overlay.deleteCollection(id)),
    restoreCollection(saved) {
      if (legacy(saved.id) || (saved.kind !== 'own' && !own.device)) return overlay.restoreCollection(saved)
      direct.restoreCollection(saved)
      if (saved.kind === 'own') own.adopt(saved.id)
    },
    addToCollection(id, ids) {
      kept(ids)
      return route(id, () => direct.addToCollection(id, ids), () => overlay.addToCollection(id, ids))
    },
    removeFromCollection(id, ids) {
      kept(ids)
      return route(id, () => direct.removeFromCollection(id, ids), () => overlay.removeFromCollection(id, ids))
    },
    reorderCollection(id, ids) {
      kept(ids)
      return route(id, () => direct.reorderCollection(id, ids), () => overlay.reorderCollection(id, ids))
    },
    markOpened: (id) => (own.device ? direct.markOpened(id) : undefined),
  }
}
