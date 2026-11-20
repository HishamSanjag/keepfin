// One person's own library state on a Keepfin Server: favorites, plays, resume points and playlists.
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../files.js'
import type {Collection} from '../../../packages/shared/library.js'
import {applyPlayback, type PlaybackFields} from '../../../packages/shared/playbackRules.js'

export const MAX_FAVORITES = 200_000
export const MAX_PLAYLISTS = 5_000
export const MAX_PLAYLIST_ITEMS = 20_000
const WRITE_DELAY = 500

type StateFile = {version: 1; favorites: string[]; items: Record<string, PlaybackFields>; playlists: Collection[]}

export type PlaybackReport = {position?: number; finished?: boolean; at: number; kind?: string; duration?: number}

export type ItemOverlay = {favorite: boolean; plays: number; lastPlayedAt?: number; position?: number; watched?: boolean}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256

export class PersonState {
  private favorites = new Set<string>()
  private items = new Map<string, PlaybackFields>()
  private lists = new Map<string, Collection>()
  private readonly counted = new Map<string, boolean>()
  private timer?: NodeJS.Timeout
  private dirty = false
  private readonly file: string

  constructor(dir: string, private readonly delay = WRITE_DELAY) {
    this.file = path.join(dir, 'state.json')
  }

  load() {
    const raw = readJson<Partial<StateFile>>(this.file, {})
    this.favorites = new Set((Array.isArray(raw.favorites) ? raw.favorites : []).filter(isId).slice(0, MAX_FAVORITES))
    this.items.clear()
    for (const [id, fields] of Object.entries(raw.items && typeof raw.items === 'object' ? raw.items : {})) {
      if (fields && typeof fields === 'object') this.items.set(id, {...fields})
    }
    this.lists.clear()
    for (const list of (Array.isArray(raw.playlists) ? raw.playlists : []).slice(0, MAX_PLAYLISTS)) {
      if (list && typeof list === 'object' && isId(list.id) && Array.isArray(list.itemIds)) {
        this.lists.set(list.id, {...list, kind: 'own', itemIds: list.itemIds.filter(isId).slice(0, MAX_PLAYLIST_ITEMS)})
      }
    }
  }

  setFavorite(id: string, on: boolean) {
    if (!isId(id)) throw new Error('Choose an item.')
    if (on) {
      if (!this.favorites.has(id) && this.favorites.size >= MAX_FAVORITES) throw new Error('There are too many favorites.')
      this.favorites.add(id)
    } else this.favorites.delete(id)
    this.touch()
  }

  favorite(id: string) {
    return this.favorites.has(id)
  }

  favoriteIds(): string[] {
    return [...this.favorites]
  }

  recordPlayback(id: string, report: PlaybackReport) {
    if (!isId(id)) throw new Error('Choose an item.')
    const fields = this.items.get(id) ?? {}
    this.counted.set(id, applyPlayback(fields, report, this.counted.get(id) ?? false))
    this.items.set(id, fields)
    this.touch()
  }

  /** The person's fields for one item; plays count 0 when absent. */
  overlay(id: string): ItemOverlay {
    const fields = this.items.get(id)
    return {favorite: this.favorites.has(id), plays: fields?.plays ?? 0, lastPlayedAt: fields?.lastPlayedAt, position: fields?.position, watched: fields?.watched}
  }

  /** Keeps what an item's library said about it (the first owner's favorite on a member's item moves here); what is already here stays. */
  adoptOverlay(id: string, fields: Partial<ItemOverlay>) {
    if (!isId(id)) throw new Error('Choose an item.')
    if (fields.favorite) this.favorites.add(id)
    const kept = this.items.get(id) ?? {}
    if (fields.plays && !kept.plays) kept.plays = fields.plays
    if (fields.lastPlayedAt !== undefined && kept.lastPlayedAt === undefined) kept.lastPlayedAt = fields.lastPlayedAt
    if (fields.position !== undefined && kept.position === undefined) kept.position = fields.position
    if (fields.watched && !kept.watched) kept.watched = true
    if (Object.keys(kept).length) this.items.set(id, kept)
    this.touch()
  }

  /** The item is in this person's own library now: the favorite and playback fields kept here are dropped. */
  dropOverlay(id: string) {
    const had = [this.favorites.delete(id), this.items.delete(id)].some(Boolean)
    this.counted.delete(id)
    if (had) this.touch()
  }

  playlists(): Collection[] {
    return [...this.lists.values()].map((list) => ({...list, itemIds: [...list.itemIds]}))
  }

  savePlaylist(list: Collection) {
    if (!isId(list.id) || typeof list.name !== 'string') throw new Error('The playlist is not valid.')
    if (!this.lists.has(list.id) && this.lists.size >= MAX_PLAYLISTS) throw new Error('There are too many playlists.')
    if (list.itemIds.length > MAX_PLAYLIST_ITEMS) throw new Error('The playlist is too long.')
    this.lists.set(list.id, {...list, kind: 'own', itemIds: [...list.itemIds]})
    this.touch()
  }

  deletePlaylist(id: string) {
    if (this.lists.delete(id)) this.touch()
  }

  /** Adds ids the playlist does not hold yet, in the order given, at the end or at a position. */
  addToPlaylist(id: string, ids: string[], at?: number) {
    const list = this.playlist(id)
    const fresh = [...new Set(ids.filter(isId))].filter((item) => !list.itemIds.includes(item))
    if (list.itemIds.length + fresh.length > MAX_PLAYLIST_ITEMS) throw new Error('The playlist is too long.')
    list.itemIds.splice(at === undefined ? list.itemIds.length : Math.max(0, Math.min(at, list.itemIds.length)), 0, ...fresh)
    list.updatedAt = Date.now()
    this.touch()
  }

  removeFromPlaylist(id: string, ids: string[]) {
    const list = this.playlist(id)
    const drop = new Set(ids)
    list.itemIds = list.itemIds.filter((item) => !drop.has(item))
    list.updatedAt = Date.now()
    this.touch()
  }

  /** Ids named come first, in that order; items not named keep their order after them. */
  reorderPlaylist(id: string, ids: string[]) {
    const list = this.playlist(id)
    const held = new Set(list.itemIds)
    const named = [...new Set(ids)].filter((item) => held.has(item))
    const first = new Set(named)
    list.itemIds = [...named, ...list.itemIds.filter((item) => !first.has(item))]
    list.updatedAt = Date.now()
    this.touch()
  }

  /** Items deleted from the library leave favorites, plays and playlists. */
  forgetItems(ids: string[]) {
    const gone = new Set(ids)
    for (const id of gone) {
      this.favorites.delete(id)
      this.items.delete(id)
      this.counted.delete(id)
    }
    for (const list of this.lists.values()) list.itemIds = list.itemIds.filter((item) => !gone.has(item))
    this.touch()
  }

  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.dirty) return
    this.dirty = false
    const file: StateFile = {version: 1, favorites: [...this.favorites], items: Object.fromEntries(this.items), playlists: [...this.lists.values()]}
    writeJsonAtomic(this.file, file)
  }

  close() {
    this.flush()
  }

  private playlist(id: string): Collection {
    const list = this.lists.get(id)
    if (!list) throw new Error('That playlist no longer exists.')
    return list
  }

  private touch() {
    this.dirty = true
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      try {
        this.flush()
      } catch (error) {
        console.error("Could not save a person's library state:", error)
      }
    }, this.delay)
    this.timer.unref()
  }
}
