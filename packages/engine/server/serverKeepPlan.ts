// Which of the library's items this PC keeps (spec 4.1): in 'everything' all; in 'auto' the always-kept ones plus the core's automatic picks.
import {autoPicks, type KeepCandidate} from '../../shared/core/copies.js'
import type {SyncViews} from '../../shared/core/sync.js'
import type {KeptName, ServerKeepState} from '../../shared/serverMode.js'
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
  /** Items whose file this PC should hold. */
  wanted: Set<string>
  /** Items the person marked (through a space, a playlist or the item itself); everything is "always" in 'everything'. */
  always: Set<string>
  picked: Set<string>
}

export function chooseKept(infos: ItemInfo[], views: Pick<SyncViews, 'playlists' | 'sets'>, settings: KeepSettings, mode: 'everything' | 'auto', capBytes: number, nowMs: number, uploadedHere: ReadonlySet<string>): KeepPlan {
  if (mode === 'everything') {
    const all = new Set(infos.map((i) => i.id))
    return {wanted: all, always: all, picked: new Set()}
  }
  const spaces = new Set(settings.always.spaces)
  const marked = new Set(settings.always.items)
  for (const playlist of views.playlists) if (settings.always.playlists.includes(playlist.id)) for (const song of playlist.songs) marked.add(song.item)
  const always = new Set(infos.filter((i) => marked.has(i.id) || spaces.has(i.space)).map((i) => i.id))
  const favourites = new Set(views.sets.favourites ?? [])
  const pool: KeepCandidate[] = infos.filter((i) => !always.has(i.id)).map((i) => ({itemId: i.id, bytes: i.size, favourite: favourites.has(i.id), lastPlayedAt: i.played}))
  const picked = new Set(autoPicks(pool, always, new Set([...settings.downloadedHere, ...uploadedHere]), {capBytes, sinceDays: AUTO_SINCE_DAYS}, nowMs))
  return {wanted: new Set([...always, ...picked]), always, picked}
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
