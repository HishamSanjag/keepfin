// What this PC does with the place of one file or many (dev-docs/plans/FILES-AND-PLACES.md sections 4 and 6): the facts a card needs,
// Get it on this PC, Remove from this PC and Free up space. A file leaves this PC only when another place is confirmed to hold it right
// now (the server answers a HEAD, or a copy that was verified holds it), never when it is the only copy and never when it is kept. Letting a
// file go is recorded (R2, R3): this PC says it no longer holds it, and the keep rules do not bring it back.
import fs from 'node:fs/promises'
import type {SyncViews} from '../../shared/core/sync.js'
import type {FreeUpResult, ServerPauseInfo} from '../../shared/serverMode.js'
import type {ItemServerFacts} from '../../shared/where.js'
import {isContent} from '../copies/removeChecked.js'
import {resolvePlacement} from '../store/device.js'
import type {ServerFiles, PlaceChange} from './serverFiles.js'
import type {KeepStore} from './serverKeep.js'
import {words} from '../words.js'

type Views = Pick<SyncViews, 'items' | 'placements' | 'spaces' | 'playlists' | 'sets'>
const CONTENT = /^sha256:([0-9a-f]{64})$/

export interface PlaceOpsDeps {
  /** The files step, while a server is connected. */
  files?: ServerFiles
  keep?: KeepStore
  root: string
  replicaId: string
  views(): Promise<Views> | Views
  place(changes: PlaceChange[]): Promise<void>
  /** The server answers now. */
  reachable(): boolean
  /** A connected copy on a drive holds this content right now (its file is read): another place for the rule that nothing is let go unless one holds it. */
  copyHolds?(contentId: string): Promise<boolean> | boolean
  /** The files of a Get or a Remove changed what is on disk. */
  changed?(): void
  log?(line: string): void
}

type Held = {id: string; hex: string; size: number; space: string; file: string}

export class PlaceOps {
  constructor(private readonly deps: PlaceOpsDeps) {}

  /** The items of the library that have a file on this PC, as they are on disk now. */
  private async here(views: Views): Promise<Held[]> {
    const out: Held[] = []
    for (const item of views.items) {
      const head = item.status === 'present' ? item.heads[0] : undefined
      const hex = head && CONTENT.exec(head.content)?.[1]
      if (!head || !hex) continue
      const mine = views.placements[item.id]?.[this.deps.replicaId]
      const file = typeof mine === 'string' ? resolvePlacement(mine, this.deps.root, []) : undefined
      const found = file ? await fs.stat(file).catch(() => undefined) : undefined
      if (file && found?.isFile() && found.size === head.size) out.push({id: item.id, hex, size: head.size, space: String(item.fields.space), file})
    }
    return out
  }

  private async keptIds(views: Views): Promise<Set<string>> {
    const settings = await this.deps.keep?.read()
    if (!settings) return new Set()
    // only what is marked Keep on this PC (directly, or by its space or playlist); Keep everything is the size of the automatic part, and
    // what the person lets go stays let go (plan FILES-AND-PLACES R3)
    const items = new Set(settings.always.items)
    for (const id of settings.always.playlists) for (const e of views.playlists.find((p) => p.id === id)?.songs ?? []) items.add(e.item)
    for (const item of views.items) if (settings.always.spaces.includes(String(item.fields.space))) items.add(item.id)
    return items
  }

  /** The items one keep rule covers: the item itself, the items of a space, or the songs of a playlist. */
  async covered(kind: 'space' | 'playlist' | 'item', id: string): Promise<string[]> {
    if (kind === 'item') return [id]
    const views = await this.deps.views()
    if (kind === 'playlist') return (views.playlists.find((p) => p.id === id)?.songs ?? []).map((e) => e.item)
    return views.items.filter((item) => String(item.fields.space) === id).map((item) => item.id)
  }

  /** Is another place confirmed to hold this file now? Returns the reason it is not when it is not. With [read] both files are read, as before a removal. */
  private async confirmed(held: Held, signal: AbortSignal, read: boolean): Promise<string | undefined> {
    const {files} = this.deps
    if (read && !(await isContent(held.file, `sha256:${held.hex}`, signal))) return `This file was changed on ${words.thisPc}, so it stays.`
    if (files && this.deps.reachable() && (await files.confirmHeld(held.hex, signal, read).catch(() => false))) return undefined
    if (await this.deps.copyHolds?.(`sha256:${held.hex}`)) return undefined
    return files && !this.deps.reachable() ? 'Your server cannot be reached, so Keepfin cannot be sure it holds this file.' : 'This is the only copy. It stays until another place holds it.'
  }

  /** What a card and the item menu need to know about one item. */
  async facts(itemId: string, signal: AbortSignal): Promise<ItemServerFacts | undefined> {
    const {files} = this.deps
    if (!files) return undefined
    const views = await this.deps.views()
    const item = views.items.find((i) => i.id === itemId && i.status === 'present')
    const hex = CONTENT.exec(item?.heads[0]?.content ?? '')?.[1]
    if (!item || !hex) return undefined
    const reachable = this.deps.reachable()
    // ask the server once when it can be reached; offline, a file that is not here came from the server's library, but one this PC
    // holds (a download made while away) is not known to be on the server yet
    const here = typeof views.placements[itemId]?.[this.deps.replicaId] === 'string'
    const holds = files.holds(hex) || (reachable ? await files.confirmHeld(hex, signal).catch(() => false) : !here)
    return {holds, reachable, coming: await files.coming(itemId), noRoom: files.noRoomFor(itemId), kept: (await this.keptIds(views)).has(itemId)}
  }

  /** Get it on this PC. */
  async get(itemId: string, signal: AbortSignal): Promise<void> {
    const {files} = this.deps
    if (!files) throw new Error('Connect to your server first, or connect the device that holds it.')
    if (!this.deps.reachable()) throw new Error('Your server cannot be reached right now. Try again when it is on.')
    await this.deps.keep?.noteGot(itemId)
    if ((await files.fetchItem(itemId, signal)) === 'missing') throw new Error('Your server does not have this file yet.')
    this.deps.log?.('files: got one file on this PC')
    this.deps.changed?.()
  }

  /** Remove from this PC: the listed items, each only when another place holds it. */
  async remove(itemIds: readonly string[], signal: AbortSignal): Promise<FreeUpResult> {
    const views = await this.deps.views()
    const wanted = new Set(itemIds)
    const kept = await this.keptIds(views)
    return this.letGo((await this.here(views)).filter((h) => wanted.has(h.id)), kept, signal, true)
  }

  /** Free up space: how much it would free, or frees it now. */
  async freeUp(preview: boolean, signal: AbortSignal): Promise<FreeUpResult> {
    const views = await this.deps.views()
    const kept = await this.keptIds(views)
    return this.letGo(await this.here(views), kept, signal, false, preview)
  }

  private async letGo(candidates: Held[], kept: Set<string>, signal: AbortSignal, named: boolean, preview = false): Promise<FreeUpResult> {
    const result: FreeUpResult = {files: 0, bytes: 0, refused: []}
    const go: Held[] = []
    for (const held of candidates) {
      signal.throwIfAborted()
      if (kept.has(held.id)) {
        if (named) result.refused.push({item: held.id, reason: `Stop keeping it on ${words.thisPc} first.`})
        continue
      }
      const why = await this.confirmed(held, signal, !preview)
      if (why) {
        if (named) result.refused.push({item: held.id, reason: why})
        continue
      }
      go.push(held)
    }
    result.files = go.length
    result.bytes = go.reduce((n, h) => n + h.size, 0)
    if (preview || !go.length) return result
    // recorded first, so the files step cannot bring them back while they go
    await this.deps.keep?.setLetGo(go.map((h) => h.id), true)
    for (const held of go) await fs.rm(held.file, {force: true})
    await this.deps.place(go.map((h) => ({item: h.id, path: null})))
    this.deps.files?.forget(go.map((h) => h.id))
    this.deps.log?.(`files: removed ${go.length} file${go.length === 1 ? '' : 's'} from this PC; ${go.length === 1 ? 'another place holds it' : 'other places hold them'}`)
    this.deps.changed?.()
    return result
  }

  /** What Pause and Leave ask first. */
  async pauseInfo(): Promise<ServerPauseInfo> {
    const views = await this.deps.views()
    const held = new Set((await this.here(views)).map((h) => h.id))
    let onlyOnServer = 0
    let onlyOnServerBytes = 0
    for (const item of views.items) {
      const head = item.status === 'present' ? item.heads[0] : undefined
      if (!head || !CONTENT.test(head.content) || held.has(item.id)) continue
      onlyOnServer++
      onlyOnServerBytes += head.size
    }
    return {onlyOnServer, onlyOnServerBytes, held: held.size}
  }

  /** "Get them, then pause": every file only the server holds comes down (one after the other, progress reported). */
  async fetchAll(signal: AbortSignal, progress: (done: number, total: number) => void): Promise<{done: number; total: number}> {
    const {files} = this.deps
    if (!files) return {done: 0, total: 0}
    const views = await this.deps.views()
    const have = new Set((await this.here(views)).map((h) => h.id))
    const todo = views.items.filter((i) => i.status === 'present' && CONTENT.test(i.heads[0]?.content ?? '') && !have.has(i.id))
    await this.deps.keep?.setLetGo(todo.map((i) => i.id), false)
    let done = 0
    progress(0, todo.length)
    for (const item of todo) {
      signal.throwIfAborted()
      if ((await files.fetchItem(item.id, signal)) === 'ok') done++
      progress(done, todo.length)
    }
    return {done, total: todo.length}
  }
}
