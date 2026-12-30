// What a library item is on this PC (plan FILES-AND-PLACES section 6): the one plain state, its words and the actions, decided by the shared
// core from facts the engine gathers (where the item is held, what the server knows). Facts are asked once per item (again after a minute,
// and whenever the places change) and a row hears only about its own item.
import {words} from '../platformWords'
import {useEffect, useSyncExternalStore} from 'react'
import {itemActions, itemPlace, type ItemAction, type ItemPlace, type PlaceFacts} from '../../shared/core/places'
import {notOnThisPc, type LibraryItem} from '../../shared/library'
import type {WhereItemView} from '../../shared/where'
import {native, onPush, serverMode} from '../bridge'
import {getWhereItem} from '../settings/where/whereApi'

const DEVICE = words.thisPc
const TTL_MS = 60_000
const WIDTH = 4

type Entry = {at: number; view: WhereItemView | null}
const views = new Map<string, Entry>()
const listeners = new Map<string, Set<() => void>>()
const versions = new Map<string, number>()
const queue: string[] = []
let flying = 0
let started = false

const bump = (id: string) => {
  versions.set(id, (versions.get(id) ?? 0) + 1)
  listeners.get(id)?.forEach((listener) => listener())
}

function pump() {
  while (flying < WIDTH && queue.length) {
    const id = queue.shift()!
    flying++
    getWhereItem(id)
      .then((view) => views.set(id, {at: Date.now(), view}))
      .catch(() => undefined)
      .finally(() => {
        flying--
        bump(id)
        pump()
      })
  }
}

function ensure(id: string) {
  const known = views.get(id)
  if (known && Date.now() - known.at < TTL_MS) return
  views.set(id, {at: Date.now(), view: known?.view ?? null})
  if (!queue.includes(id)) queue.push(id)
  pump()
}

/** The places changed (the server came or went, a copy finished): every row asks again. */
function startOnce() {
  if (started || !native || serverMode) return
  started = true
  let lastLink = ''
  onPush((event) => {
    if (event.type === 'server') {
      // only a change of the link itself matters here, not each progress tick
      const key = `${event.state.connection ? 1 : 0}${event.state.status.state}`
      if (key === lastLink) return
      lastLink = key
    } else if (event.type !== 'where') return
    for (const [id, entry] of views) {
      views.set(id, {...entry, at: 0})
      if (listeners.get(id)?.size) bump(id)
    }
  })
}

export type ItemPlaceView = {place: ItemPlace; actions: ItemAction[]; kept: boolean; facts: PlaceFacts; view: WhereItemView | null}

/** The state of an item from its record and what is known of where it is held. Without the facts a file that is here shows nothing extra. */
export function placeOf(item: Pick<LibraryItem, 'missing' | 'path'>, view: WhereItemView | null): ItemPlaceView | undefined {
  const away = notOnThisPc(item)
  if (!view && !away && !item.missing) return undefined
  const server = view?.server
  const facts: PlaceFacts = {
    fileHere: !item.missing,
    missingHere: !!item.missing && !away,
    comingProgress: server?.coming,
    serverHolds: server?.holds ?? false,
    serverReachable: server?.reachable ?? false,
    noRoomOnServer: server?.noRoom ?? false,
    // the server's facts come only while it is connected and not paused
    withServer: !!server,
    others: (view?.places ?? []).filter((p) => !p.thisDevice && !p.server).map((p) => ({name: p.name, kind: p.kind ?? 'device', reachable: !p.offline, playable: p.playable ?? false})),
  }
  const kept = server?.kept ?? false
  return {place: itemPlace(facts, DEVICE), actions: itemActions(facts, kept, DEVICE), kept, facts, view}
}

/** The line for an item that is not on this PC (on your server, on a device, coming here), or undefined for a file that is here or missing. */
export function awayLine(state: ItemPlaceView | undefined): string | undefined {
  const kind = state?.place.kind
  return kind === 'server' || kind === 'place' || kind === 'unreachable' || kind === 'coming' ? state!.place.line : undefined
}

/** "Only on this PC · no room on the server": the one line a file that is here carries. */
export const soloLine = (state: ItemPlaceView | undefined): string | undefined => (state?.place.kind === 'onlyHere' && state.place.noRoomOnServer ? state.place.line : undefined)

/** The state of one item, with its facts asked for and kept current. */
export function useItemPlace(item: Pick<LibraryItem, 'id' | 'missing' | 'path'> | undefined): ItemPlaceView | undefined {
  const id = item?.id
  const version = useSyncExternalStore(
    (listener) => {
      if (!id || !native || serverMode) return () => undefined
      startOnce()
      let set = listeners.get(id)
      if (!set) listeners.set(id, (set = new Set()))
      set.add(listener)
      return () => void set!.delete(listener)
    },
    () => (id ? versions.get(id) ?? 0 : 0),
  )
  // asked again after each change of the item's version: a change of places makes its facts stale (ensure skips fresh ones)
  useEffect(() => {
    if (id && native && !serverMode) ensure(id)
  }, [id, version])
  return item && native && !serverMode ? placeOf(item, views.get(item.id)?.view ?? null) : undefined
}

/** The state of an item as far as it is known now (the menu uses it; it never asks). */
export const peekPlace = (item: Pick<LibraryItem, 'id' | 'missing' | 'path'>): ItemPlaceView | undefined => (native && !serverMode ? placeOf(item, views.get(item.id)?.view ?? null) : undefined)

/** Forgets what is known about these items (after Get, Remove or Free up), so the next look asks again. */
export function placesChanged(ids: readonly string[]) {
  for (const id of ids) {
    views.delete(id)
    bump(id)
  }
}
