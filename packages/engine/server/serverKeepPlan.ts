// Which of the library's items this PC keeps (spec 4.1): the keep rules become the core's holds and the copies' own function reads the set.
import type {DatabaseSync} from 'node:sqlite'
import type {SyncViews} from '../../shared/core/sync.js'
import type {KeptName, ServerKeepState} from '../../shared/serverMode.js'
import {desiredEntries, type Holds} from '../sqlstate/desired.js'
import {AUTO_SINCE_DAYS, type KeepSettings} from './serverKeep.js'

/** A present item with a file, as the files step sees it. */
export interface ItemInfo {
  id: string
  hex: string
  /** Bytes of the head revision. */
  size: number
  space: string
  played: number | null
  /** The file on this PC, when there is one. */
  local?: {placement: string; file: string; size: number}
}

export interface KeepPlan {
  /** Items whose file this PC should hold, and the path each goes to (the first head's). */
  wanted: Map<string, string>
  /** Items the person marked (through a space, a playlist or the item itself); everything is "always" in 'everything'. */
  always: Set<string>
  picked: Set<string>
}

/** The keep rules as the holds a copy has: everything, or the always-kept choices plus the automatic tier up to a size. */
export function holdsOf(settings: KeepSettings, mode: 'everything' | 'auto', capBytes: number): Holds {
  if (mode === 'everything') return {all: true, spaces: [], playlists: [], favourites: false, smart: []}
  return {all: false, spaces: settings.always.spaces, playlists: settings.always.playlists, favourites: false, smart: [], items: settings.always.items, auto: {capBytes, sinceDays: AUTO_SINCE_DAYS}}
}

/** What this PC wants of the library, from the copies' desired-set function over the library's tables. */
export function planKept(db: DatabaseSync, replicaId: string, holds: Holds, downloadedHere: ReadonlySet<string>, nowMs: number): KeepPlan {
  const keep = {downloadedHere, nowMs, anyPlacement: true}
  const wanted = new Map<string, string>()
  for (const e of desiredEntries(db, replicaId, holds, false, false, undefined, keep)) if (!wanted.has(e.itemId)) wanted.set(e.itemId, e.path)
  if (!holds.auto) return {wanted, always: new Set(wanted.keys()), picked: new Set()}
  const always = new Set<string>()
  for (const e of desiredEntries(db, replicaId, {...holds, auto: undefined}, false, false, undefined, keep)) always.add(e.itemId)
  return {wanted, always, picked: new Set([...wanted.keys()].filter((id) => !always.has(id)))}
}

const sum = (infos: ItemInfo[], keep: (i: ItemInfo) => boolean) => infos.reduce((n, i) => (i.local && keep(i) ? n + i.local.size : n), 0)

/** What the Server page shows, from the items as they are on disk now (after any removal). */
export function keepState(infos: ItemInfo[], views: Pick<SyncViews, 'items' | 'playlists' | 'spaces'>, settings: KeepSettings, plan: {mode: 'everything' | 'auto'; capBytes: number; chosen: boolean}, kept: KeepPlan): ServerKeepState {
  const names = (ids: string[], rows: {id: string; present?: boolean; fields: Record<string, unknown>}[], field: string): KeptName[] =>
    ids.flatMap((id) => {
      const row = rows.find((r) => r.id === id)
      return row && row.present !== false ? [{id, name: String(row.fields[field] ?? '')}] : []
    })
  return {
    mode: plan.mode,
    chosen: plan.chosen,
    capBytes: plan.capBytes,
    usedBytes: plan.mode === 'everything' ? sum(infos, () => true) : sum(infos, (i) => !kept.always.has(i.id)),
    alwaysBytes: plan.mode === 'everything' ? 0 : sum(infos, (i) => kept.always.has(i.id)),
    always: {
      spaces: names(settings.always.spaces, views.spaces, 'name'),
      playlists: names(settings.always.playlists, views.playlists, 'name'),
      items: names(settings.always.items, views.items.filter((i) => i.status === 'present'), 'title'),
    },
  }
}
