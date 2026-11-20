// Files between this computer and the server, what this PC keeps: after the segments, the files the keep rules want (all of them, or the always-kept ones plus the
// automatic part) come down (hash-checked, resumable), and every file the server lacks goes up. A file is removed only by the core's
// eviction order and only when the server is confirmed to hold it.
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {SyncViews} from '../../shared/core/sync.js'
import {evictionOrder} from '../../shared/core/copies.js'
import type {ServerKeepState} from '../../shared/serverMode.js'
import {renameWithRetry} from '../fsutil.js'
import {PeerTransport, PeerTransportError} from '../net/peerTransport.js'
import {collect} from '../net/client.js'
import type {NetLibrary} from '../net/types.js'
import {resolvePlacement} from '../store/device.js'
import type {ServerClient} from './serverClient.js'
import {emptyKeep, resolveKeep, type KeepStore} from './serverKeep.js'
import {trashDeletedFiles} from './serverTrash.js'
import {chooseKept, keepState, type ItemInfo, type KeepPlan} from './serverKeepPlan.js'

type Maybe<T> = T | Promise<T>
const CONTENT = /^sha256:([0-9a-f]{64})$/

export interface ServerFilesDeps {
  client: Pick<ServerClient, 'request' | 'asPeer'> & Partial<Pick<ServerClient, 'json'>>
  lib: Pick<NetLibrary, 'root' | 'libraryId'>
  store: {views(): Maybe<Pick<SyncViews, 'items' | 'placements' | 'spaces' | 'playlists' | 'sets'>>}
  /** What this PC keeps (serverKeep.ts). */
  keep?: Pick<KeepStore, 'read' | 'noteDownloadedHere'>
  /** Free bytes on the disk of the Keepfin folder. */
  freeBytes?: () => Promise<number>
  now?: () => number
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
  private readonly madeHere = new Set<string>() // items made on this PC (the server lacked their file): they come first in the automatic part
  private readonly fetched = new Set<string>() // content this process took from the server: not made here, even if the server loses it
  private readonly trashed = new Set<string>() // deleted items whose file was already looked at
  private bootId: string | undefined
  private kept: ServerKeepState | undefined

  private readonly keep: NonNullable<ServerFilesDeps['keep']>

  constructor(private readonly deps: ServerFilesDeps) {
    this.keep = deps.keep ?? {read: async () => emptyKeep(), noteDownloadedHere: async () => undefined} // no saved choice: keep everything
  }

  /** The items that are "not on the server: no room". */
  notOnServer(): NoRoom[] {
    return [...this.noRoom.values()]
  }

  /** What this PC keeps, as of the last pass. */
  keepState(): ServerKeepState | undefined {
    return this.kept
  }

  async run(signal: AbortSignal): Promise<FilesReport> {
    await this.noticeRestart(signal)
    const {root} = this.deps.lib
    const views = await this.deps.store.views()
    await trashDeletedFiles(root, views, this.trashed, this.deps.log)
    const settings = await this.keep.read()
    const infos: ItemInfo[] = []
    const uploads: {item: string; hex: string; size: number; file: string; placement: string}[] = []
    const present = new Set<string>()
    const targets = new Map<string, string>() // where a missing file goes
    const spaceFolders = new Map(views.spaces.map((space) => [space.id, typeof space.fields.folder === 'string' ? space.fields.folder : '']))
    for (const item of views.items) {
      const head = item.status === 'present' ? item.heads[0] : undefined
      const hex = head && CONTENT.exec(head.content)?.[1]
      if (!head || !hex) continue
      present.add(item.id)
      const placements = Object.values(views.placements[item.id] ?? {}).filter((p): p is string => typeof p === 'string')
      const where = placements.map((placement) => ({placement, file: resolvePlacement(placement, root, [])})).filter((w): w is {placement: string; file: string} => !!w.file)
      if (!where.length) continue
      let local: ItemInfo['local']
      for (const w of where) {
        const stat = await fs.stat(w.file).catch(() => undefined)
        if (stat?.isFile()) {
          local = {...w, size: stat.size}
          break
        }
      }
      const played = typeof item.fields.lastPlayedAt === 'number' ? item.fields.lastPlayedAt : null
      infos.push({id: item.id, hex, size: head.size, space: String(item.fields.space), played, local})
      if (!local) targets.set(item.id, where[0].file)
      else if (local.size === head.size && !this.known.has(hex) && !this.refused.has(hex)) uploads.push({item: item.id, hex, size: local.size, file: local.file, placement: serverPlacement(local.placement, spaceFolders.get(String(item.fields.space)))})
    }
    for (const id of this.noRoom.keys()) if (!present.has(id)) this.noRoom.delete(id)

    const missing = infos.reduce((n, i) => (i.local ? n : n + i.size), 0)
    const resolved = resolveKeep(settings.choice, await (this.deps.freeBytes?.() ?? Number.MAX_SAFE_INTEGER), missing)
    const plan = chooseKept(infos, views, settings, resolved.mode, resolved.capBytes, (this.deps.now ?? Date.now)(), this.madeHere)
    const downloads = infos.filter((i) => !i.local && plan.wanted.has(i.id)).map((i) => ({info: i, hex: i.hex, target: targets.get(i.id) as string}))

    let downloaded = 0
    let uploaded = 0
    let left = 0
    const transport = new PeerTransport({client: this.deps.client.asPeer(), libraryId: this.deps.lib.libraryId, device: 'this device'})
    await pool(this.deps.concurrency ?? 2, [...downloads.map((d) => async () => ((await this.download(transport, d.hex, d.target, signal)) ? (downloaded++, this.fetched.add(d.hex), (d.info.local = {placement: '', file: d.target, size: d.info.size})) : left++)), ...uploads.map((u) => async () => {
      const result = await this.upload(u, signal)
      if (result === 'sent') uploaded++
      if (result !== 'have' && !this.fetched.has(u.hex)) this.madeHere.add(u.item)
    })], signal)
    left += uploads.filter((u) => !this.known.has(u.hex) && !this.refused.has(u.hex) && !this.noRoom.has(u.item)).length
    await this.keep.noteDownloadedHere([...this.madeHere])
    const removed = resolved.mode === 'auto' ? await this.evict(infos, plan, resolved.capBytes, signal) : new Set<string>()
    for (const info of infos) if (removed.has(info.id)) info.local = undefined
    this.kept = keepState(infos, views, settings, resolved, plan)
    return {downloaded, uploaded, pending: left}
  }

  /** A server that started again (maybe from an older backup) may have lost files it held before: ask again instead of trusting what was seen. */
  private async noticeRestart(signal: AbortSignal): Promise<void> {
    const hello = await this.deps.client.json?.<{bootId?: string}>('GET', '/api/v1/sync/hello', {timeoutMs: 5000, signal}).catch(() => undefined)
    if (typeof hello?.bootId !== 'string') return
    if (this.bootId && hello.bootId !== this.bootId) this.known.clear()
    this.bootId = hello.bootId
  }

  /** Removes automatic files over the size (the core's order), and only ones the server is confirmed to hold. Returns the items it removed. */
  private async evict(infos: ItemInfo[], plan: KeepPlan, capBytes: number, signal: AbortSignal): Promise<Set<string>> {
    const kept = infos.filter((i) => i.local && !plan.always.has(i.id))
    // the picked ones count as protected, so what is left of the size is for the rest
    const room = Math.max(0, capBytes - infos.reduce((n, i) => (plan.picked.has(i.id) ? n + i.size : n), 0))
    const loose = kept.filter((i) => !plan.picked.has(i.id))
    if (loose.reduce((n, i) => n + (i.local?.size ?? 0), 0) <= room) return new Set()
    await pool(this.deps.concurrency ?? 2, loose.filter((i) => !this.known.has(i.hex) && i.local?.size === i.size).map((i) => () => this.confirm(i.hex, signal)), signal)
    const files = kept.map((i) => ({path: (i.local as {file: string}).file, itemId: i.id, contentId: `sha256:${i.hex}`, bytes: (i.local as {size: number}).size, tier: plan.picked.has(i.id) ? ('always' as const) : ('auto' as const), lastPlayedAt: i.played}))
    const confirmed = new Set(kept.filter((i) => this.known.has(i.hex) && i.local?.size === i.size).map((i) => `sha256:${i.hex}`))
    const removed = new Set<string>()
    for (const file of evictionOrder(files, room, confirmed)) {
      await fs.rm(file.path, {force: true})
      removed.add(file.itemId)
    }
    return removed
  }

  /** The server holds this content (a HEAD on the revision). */
  private async confirm(hex: string, signal: AbortSignal): Promise<void> {
    const head = await this.deps.client.request('HEAD', `/v1/revisions/${hex}`, {signal})
    head.res.resume()
    if (head.status === 200) this.known.add(hex)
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
      await fs.rm(staged, {force: true}) // something took the place meanwhile: never write over it
      return true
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
