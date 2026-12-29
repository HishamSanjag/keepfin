// Files between this computer and the server, what this PC keeps: after the segments, the files the keep rules want (all of them, or the always-kept ones plus the
// automatic part) come down (hash-checked, resumable), and every file the server lacks goes up. A file is removed only by the core's
// eviction order and only when the server is confirmed to hold it.
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import type {SyncViews} from '../../shared/core/sync.js'
import {evictionOrder} from '../../shared/core/copies.js'
import type {Holds} from '../sqlstate/desired.js'
import type {ServerKeepState} from '../../shared/serverMode.js'
import {renameWithRetry} from '../fsutil.js'
import type {OpDraft} from '../store/mapping.js'
import {PeerTransport, PeerTransportError} from '../net/peerTransport.js'
import {collect} from '../net/client.js'
import type {NetLibrary} from '../net/types.js'
import {resolvePlacement} from '../store/device.js'
import type {ServerClient} from './serverClient.js'
import {emptyKeep, resolveKeep, type KeepStore} from './serverKeep.js'
import {trashDeletedFiles} from './serverTrash.js'
import {isContent} from '../copies/removeChecked.js'
import {holdsOf, keepState, planKept, type ItemInfo, type KeepPlan} from './serverKeepPlan.js'

type Maybe<T> = T | Promise<T>
const CONTENT = /^sha256:([0-9a-f]{64})$/
/** The server reads a whole file from a slow disk. */
const READ_TIMEOUT_MS = 15 * 60_000

export type PlaceChange = {item: string; path: string | null}

/** The placement writer over a store: an item.place of [replicaId] per change, as a change from outside the library index. */
export function storePlacer(store: {apply(drafts: readonly OpDraft[], options?: {external?: boolean}): Promise<void>}, replicaId: string): ServerFilesDeps['place'] {
  return (changes) => store.apply(changes.map((c) => ({kind: 'item.place', body: {item: c.item, place: replicaId, path: c.path}}) as OpDraft), {external: true})
}

export interface ServerFilesDeps {
  client: Pick<ServerClient, 'request' | 'asPeer'> & Partial<Pick<ServerClient, 'json'>>
  lib: Pick<NetLibrary, 'root' | 'libraryId'>
  store: {views(): Maybe<Pick<SyncViews, 'items' | 'placements' | 'spaces' | 'playlists' | 'sets'>>}
  /** What this PC keeps (serverKeep.ts). */
  keep?: Pick<KeepStore, 'read' | 'noteDownloadedHere'>
  /** This computer's place id in the library: the placements it records are written under it. */
  replicaId: string
  /** The library's state database: the keep set is read from it by the copies' own function. */
  dbPath: string
  /** Records (or with null takes away) this computer's placement of items. */
  place: (changes: PlaceChange[]) => Promise<void>
  /** Free bytes on the disk of the Keepfin folder. */
  freeBytes?: () => Promise<number>
  now?: () => number
  /** What a download row shows changed (a file started or finished coming here). */
  changed?: () => void
  /** Files moved at once. */
  concurrency?: number
  log?: (line: string) => void
}

export interface FilesReport {
  downloaded: number
  uploaded: number
  /** Files still to move after this pass (not counting those the server has no room for). */
  pending: number
}

/** An item whose file the server would not take for lack of room. */
export type NoRoom = {item: string; placement: string; message: string}

export class ServerFiles {
  private readonly known = new Set<string>() // content the server was seen to hold
  private readonly refused = new Set<string>() // content the server refused for a reason that will not change
  private readonly noRoom = new Map<string, NoRoom>()
  private readonly trashed = new Set<string>() // deleted items whose file was already looked at
  private readonly here_ = new Set<string>() // items whose file this PC holds, as of the last pass or action
  private readonly coming_ = new Map<string, {hex: string; size: number}>() // items whose file is being brought to this PC
  private bootId: string | undefined
  private kept: ServerKeepState | undefined

  private readonly keep: NonNullable<ServerFilesDeps['keep']>

  constructor(private readonly deps: ServerFilesDeps) {
    const memory = emptyKeep() // no saved choice: keep everything
    this.keep = deps.keep ?? {read: async () => memory, noteDownloadedHere: async (ids) => void memory.downloadedHere.push(...ids.filter((id) => !memory.downloadedHere.includes(id)))}
  }

  /** The items that are "not on the server: no room". */
  notOnServer(): NoRoom[] {
    return [...this.noRoom.values()]
  }

  /** What this PC keeps, as of the last pass. */
  keepState(): ServerKeepState | undefined {
    return this.kept
  }

  /** For a download row of the server: coming while its file is brought here, here once this PC holds it. */
  placement(id: string): {state: 'coming'; percent?: number} | {state: 'here'} | undefined {
    if (this.coming_.has(id)) return {state: 'coming'}
    return this.here_.has(id) ? {state: 'here'} : undefined
  }

  /** These items' files left this PC (Remove from this PC). */
  forget(ids: readonly string[]): void {
    for (const id of ids) this.here_.delete(id)
  }

  /** The server was seen to hold this content. */
  holds(hex: string): boolean {
    return this.known.has(hex)
  }

  /** The file of an item that is coming to this PC now: percent 0-100, -1 while unknown; undefined when nothing comes. */
  async coming(id: string): Promise<number | undefined> {
    const flight = this.coming_.get(id)
    if (!flight) return undefined
    const part = await fs.stat(path.join(this.deps.lib.root, '.keepfin', 'server-parts', `${flight.hex}.part`)).catch(() => undefined)
    return part && flight.size > 0 ? Math.min(99, Math.floor((part.size / flight.size) * 100)) : -1
  }

  /** The server had no room for this item's file. */
  noRoomFor(id: string): boolean {
    return this.noRoom.has(id)
  }

  /** Brings one item's file to this PC now (the folder of its place on the server's side). 'ok': it is here; 'missing': the server does not hold it. */
  async fetchItem(id: string, signal: AbortSignal): Promise<'ok' | 'missing'> {
    const views = await this.deps.store.views()
    const item = views.items.find((i) => i.id === id && i.status === 'present')
    const head = item?.heads[0]
    const hex = head && CONTENT.exec(head.content)?.[1]
    const placement = Object.values(views.placements[id] ?? {}).find((p): p is string => typeof p === 'string')
    const target = placement && resolvePlacement(placement, this.deps.lib.root, [])
    if (!item || !head || !hex || !placement || !target) return 'missing'
    this.coming_.set(id, {hex, size: head.size})
    this.deps.changed?.()
    try {
      const transport = new PeerTransport({client: this.deps.client.asPeer(), libraryId: this.deps.lib.libraryId, device: 'this device'})
      if (!(await this.download(transport, hex, target, signal))) return 'missing'
    } finally {
      this.coming_.delete(id)
      this.deps.changed?.()
    }
    this.known.add(hex)
    this.here_.add(id)
    await this.deps.place([{item: id, path: placement}])
    return 'ok'
  }

  async run(signal: AbortSignal): Promise<FilesReport> {
    await this.noticeRestart(signal)
    const {root} = this.deps.lib
    const replica = this.deps.replicaId
    const views = await this.deps.store.views()
    await trashDeletedFiles(root, views, this.trashed, this.deps.log)
    const settings = await this.keep.read()
    const infos: ItemInfo[] = []
    const uploads: {item: string; hex: string; size: number; file: string; placement: string}[] = []
    const present = new Set<string>()
    const gone: ItemInfo[] = [] // this PC records a file that is no longer there
    const own = new Map<string, string | null>() // this PC's placements as recorded so far in this pass
    const ownNow = (id: string) => own.get(id) ?? views.placements[id]?.[replica] ?? null
    const changes = new Map<string, string | null>()
    const setPlace = (id: string, to: string | null) => void (to === ownNow(id) ? changes.delete(id) : changes.set(id, to))
    const stat = {placed: 0, cleared: 0}
    const flushPlaces = async () => {
      if (!changes.size) return
      const batch = [...changes].map(([item, to]) => ({item, path: to}))
      await this.deps.place(batch)
      for (const c of batch) (own.set(c.item, c.path), c.path === null ? stat.cleared++ : stat.placed++)
      changes.clear()
    }
    const spaceFolders = new Map(views.spaces.map((space) => [space.id, typeof space.fields.folder === 'string' ? space.fields.folder : '']))
    for (const item of views.items) {
      const head = item.status === 'present' ? item.heads[0] : undefined
      const hex = head && CONTENT.exec(head.content)?.[1]
      if (!head || !hex) continue
      present.add(item.id)
      const mine = views.placements[item.id]?.[replica]
      const placements = Object.values(views.placements[item.id] ?? {}).filter((p): p is string => typeof p === 'string').sort((a, b) => Number(b === mine) - Number(a === mine)) // this PC's own first
      const where = placements.map((placement) => ({placement, file: resolvePlacement(placement, root, [])})).filter((w): w is {placement: string; file: string} => !!w.file)
      if (!where.length) continue
      let local: ItemInfo['local']
      for (const w of where) {
        const found = await fs.stat(w.file).catch(() => undefined)
        if (found?.isFile()) {
          local = {...w, size: found.size}
          break
        }
      }
      const played = typeof item.fields.lastPlayedAt === 'number' ? item.fields.lastPlayedAt : null
      const info: ItemInfo = {id: item.id, hex, size: head.size, space: String(item.fields.space), played, local}
      infos.push(info)
      if (!local) {
        this.here_.delete(item.id)
        if (typeof mine === 'string') gone.push(info)
      } else {
        this.here_.add(item.id)
        if (local.placement !== mine) setPlace(item.id, local.placement) // the file is here: this PC says so
        if (local.size === head.size && !this.known.has(hex) && !this.refused.has(hex)) uploads.push({item: item.id, hex, size: local.size, file: local.file, placement: serverPlacement(local.placement, spaceFolders.get(String(item.fields.space)))})
      }
    }
    for (const id of this.noRoom.keys()) if (!present.has(id)) this.noRoom.delete(id)

    const missing = infos.reduce((n, i) => (i.local ? n : n + i.size), 0)
    const resolved = resolveKeep(settings.choice, await (this.deps.freeBytes?.() ?? Number.MAX_SAFE_INTEGER), missing)
    const plan = this.plan(holdsOf(settings, resolved.mode, resolved.capBytes), settings.downloadedHere)
    const downloads = infos.flatMap((i) => {
      const rel = plan.wanted.get(i.id)
      // an item this PC let go (Remove from this PC) stays away until the person keeps or gets it again
      const target = rel && !i.local && !settings.letGo.includes(i.id) ? resolvePlacement(rel, root, []) : undefined
      return target && rel ? [{info: i, rel, target}] : []
    })

    let downloaded = 0
    let uploaded = 0
    let left = 0
    const made: string[] = [] // items the server lacked a file of: they come first in the automatic part
    const transport = new PeerTransport({client: this.deps.client.asPeer(), libraryId: this.deps.lib.libraryId, device: 'this device'})
    await pool(this.deps.concurrency ?? 2, [...downloads.map((d) => async () => ((await this.comingDownload(transport, d.info, d.target, signal)) ? (downloaded++, setPlace(d.info.id, d.rel), (d.info.local = {placement: d.rel, file: d.target, size: d.info.size})) : left++)), ...uploads.map((u) => async () => {
      const result = await this.upload(u, signal)
      if (result === 'sent') uploaded++
      if (result !== 'have') made.push(u.item)
    })], signal)
    left += uploads.filter((u) => !this.known.has(u.hex) && !this.refused.has(u.hex) && !this.noRoom.has(u.item)).length
    await this.keep.noteDownloadedHere(made)
    // a file that is gone and that the server holds is no longer held here (never when nothing else holds it)
    await pool(this.deps.concurrency ?? 2, gone.filter((i) => !i.local && !this.known.has(i.hex)).map((i) => () => this.confirmHeld(i.hex, signal)), signal)
    for (const info of gone) if (!info.local && this.known.has(info.hex)) setPlace(info.id, null)
    await flushPlaces()
    const removed = resolved.mode === 'auto' ? await this.evict(infos, plan, new Set(settings.got), resolved.capBytes, signal) : new Set<string>()
    for (const info of infos) {
      if (!removed.has(info.id)) continue
      info.local = undefined
      setPlace(info.id, null)
    }
    await flushPlaces()
    this.kept = keepState(infos, views, settings, resolved, plan)
    if (downloaded || uploaded || removed.size || stat.placed || stat.cleared) this.deps.log?.(`files: ${downloaded} came down, ${uploaded} went up, ${removed.size} let go; this PC recorded ${stat.placed} as here and ${stat.cleared} as no longer here`)
    return {downloaded, uploaded, pending: left}
  }

  /** The keep set, read by the copies' function from the library's tables. */
  private plan(holds: Holds, downloadedHere: readonly string[]): KeepPlan {
    const db = new DatabaseSync(this.deps.dbPath, {readOnly: true})
    try {
      db.exec('PRAGMA query_only = 1')
      return planKept(db, this.deps.replicaId, holds, new Set(downloadedHere), (this.deps.now ?? Date.now)())
    } finally {
      db.close()
    }
  }
  /** A server that started again (maybe from an older backup) may have lost files it held before: ask again instead of trusting what was seen. */
  private async noticeRestart(signal: AbortSignal): Promise<void> {
    const hello = await this.deps.client.json?.<{bootId?: string}>('GET', '/api/v1/sync/hello', {timeoutMs: 5000, signal}).catch(() => undefined)
    if (typeof hello?.bootId !== 'string') return
    if (this.bootId && hello.bootId !== this.bootId) this.known.clear()
    this.bootId = hello.bootId
  }

  /** Removes automatic files over the size (the core's order), and only ones the server is confirmed to hold. Returns the items it removed. */
  private async evict(infos: ItemInfo[], plan: KeepPlan, got: ReadonlySet<string>, capBytes: number, signal: AbortSignal): Promise<Set<string>> {
    const kept = infos.filter((i) => i.local && !plan.always.has(i.id) && !got.has(i.id))
    // the picked ones count as protected, so what is left of the size is for the rest
    const room = Math.max(0, capBytes - infos.reduce((n, i) => (plan.picked.has(i.id) ? n + i.size : n), 0))
    const loose = kept.filter((i) => !plan.picked.has(i.id))
    if (loose.reduce((n, i) => n + (i.local?.size ?? 0), 0) <= room) return new Set()
    const files = kept.map((i) => ({path: (i.local as {file: string}).file, itemId: i.id, contentId: `sha256:${i.hex}`, bytes: (i.local as {size: number}).size, tier: plan.picked.has(i.id) ? ('always' as const) : ('auto' as const), lastPlayedAt: i.played}))
    const held = new Set(kept.filter((i) => this.known.has(i.hex) && i.local?.size === i.size).map((i) => `sha256:${i.hex}`))
    const removed = new Set<string>()
    for (const file of evictionOrder(files, room, held)) {
      // what was seen earlier may be gone since, here or there: both files are read right before this one goes
      if (!(await this.confirmHeld(file.contentId.slice('sha256:'.length), signal, true)) || !(await isContent(file.path, file.contentId, signal))) continue
      await fs.rm(file.path, {force: true})
      removed.add(file.itemId)
    }
    return removed
  }

  /** Asks the server now whether it holds this content (never trusts what was seen before). With [read] the server reads the whole file to be sure. */
  async confirmHeld(hex: string, signal: AbortSignal, read = false): Promise<boolean> {
    const head = await this.deps.client.request('HEAD', `/v1/revisions/${hex}${read ? '?read=1' : ''}`, {signal, ...(read ? {timeoutMs: READ_TIMEOUT_MS} : {})})
    head.res.resume()
    if (head.status === 200) this.known.add(hex)
    else this.known.delete(hex)
    return head.status === 200
  }

  /** A download of the files step: the item shows as coming while it runs, and the server is known to hold it once it arrived. */
  private async comingDownload(transport: PeerTransport, info: ItemInfo, target: string, signal: AbortSignal): Promise<boolean> {
    this.coming_.set(info.id, {hex: info.hex, size: info.size})
    this.deps.changed?.()
    try {
      const done = await this.download(transport, info.hex, target, signal)
      if (done) (this.known.add(info.hex), this.here_.add(info.id))
      return done
    } finally {
      this.coming_.delete(info.id)
      this.deps.changed?.()
    }
  }

  /** True when the file is now in place. A file the server does not have yet is left for a later pass. */
  private async download(transport: PeerTransport, hex: string, target: string, signal: AbortSignal): Promise<boolean> {
    const staged = path.join(this.deps.lib.root, '.keepfin', 'server-parts', `${hex}.part`)
    await fs.mkdir(path.dirname(staged), {recursive: true})
    try {
      await transport.download('', staged, `sha256:${hex}`, signal)
    } catch (error) {
      if (error instanceof PeerTransportError && (error.kind === 'NotFound' || error.kind === 'Hash')) return false
      throw error
    }
    if (await fs.stat(target).then(() => true, () => false)) {
      await fs.rm(staged, {force: true})
      // something took the place meanwhile: never write over it, and only call it this item's when it is the same content
      return isContent(target, `sha256:${hex}`, signal)
    }
    await fs.mkdir(path.dirname(target), {recursive: true})
    await renameWithRetry(staged, target)
    return true
  }

  private async upload(u: {item: string; hex: string; size: number; file: string; placement: string}, signal: AbortSignal): Promise<'sent' | 'have' | 'no'> {
    const url = `/v1/revisions/${u.hex}`
    const head = await this.deps.client.request('HEAD', url, {signal})
    head.res.resume()
    if (head.status === 200) return this.known.add(u.hex), this.noRoom.delete(u.item), 'have'
    const response = await this.deps.client.request('PUT', `${url}?path=${encodeURIComponent(u.placement)}`, {body: createReadStream(u.file), contentLength: u.size, timeoutMs: 10 * 60_000, signal})
    const text = (await collect(response.res, 64 * 1024)).toString('utf8')
    if (response.status === 200) return this.known.add(u.hex), this.noRoom.delete(u.item), 'sent'
    let message = ''
    try {
      message = String((JSON.parse(text) as {error?: string}).error ?? '')
    } catch {
      // not JSON
    }
    if (response.status === 507) this.noRoom.set(u.item, {item: u.item, placement: u.placement, message})
    else if (response.status !== 429 && response.status < 500) this.refused.add(u.hex)
    return 'no'
  }
}

/** Where the server keeps a file: inside the folder of the item's space there (it takes nothing outside its person's spaces). */
export function serverPlacement(placement: string, folder: string | undefined): string {
  if (!folder || placement === folder || placement.startsWith(`${folder}/`)) return placement
  return `${folder}/${placement.split('/').pop()}`
}

async function pool(size: number, jobs: (() => Promise<unknown>)[], signal: AbortSignal): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      signal.throwIfAborted()
      await jobs[next++]()
    }
  }
  await Promise.all(Array.from({length: Math.min(size, jobs.length)}, worker))
}
