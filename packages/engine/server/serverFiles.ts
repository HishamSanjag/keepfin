// Files between this computer and the server, the "keep everything" slice: after the segments, every file the library's items need and
// this computer lacks comes down (hash-checked, resumable), and every file the server lacks goes up. Nothing local is ever deleted.
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {SyncViews} from '../../shared/core/sync.js'
import {renameWithRetry} from '../fsutil.js'
import {PeerTransport, PeerTransportError} from '../net/peerTransport.js'
import {collect} from '../net/client.js'
import type {NetLibrary} from '../net/types.js'
import {resolvePlacement} from '../store/device.js'
import type {ServerClient} from './serverClient.js'

type Maybe<T> = T | Promise<T>
const CONTENT = /^sha256:([0-9a-f]{64})$/

export interface ServerFilesDeps {
  client: Pick<ServerClient, 'request' | 'asPeer'>
  lib: Pick<NetLibrary, 'root' | 'libraryId'>
  store: {views(): Maybe<Pick<SyncViews, 'items' | 'placements' | 'spaces'>>}
  /** Files moved at once. */
  concurrency?: number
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

  constructor(private readonly deps: ServerFilesDeps) {}

  /** The items that are "not on the server: no room". */
  notOnServer(): NoRoom[] {
    return [...this.noRoom.values()]
  }

  async run(signal: AbortSignal): Promise<FilesReport> {
    const {root} = this.deps.lib
    const views = await this.deps.store.views()
    const downloads: {hex: string; target: string}[] = []
    const uploads: {item: string; hex: string; size: number; file: string; placement: string}[] = []
    const present = new Set<string>()
    const spaceFolders = new Map(views.spaces.map((space) => [space.id, typeof space.fields.folder === 'string' ? space.fields.folder : '']))
    for (const item of views.items) {
      const head = item.status === 'present' ? item.heads[0] : undefined
      const hex = head && CONTENT.exec(head.content)?.[1]
      if (!head || !hex) continue
      present.add(item.id)
      const placements = Object.values(views.placements[item.id] ?? {}).filter((p): p is string => typeof p === 'string')
      const where = placements.map((placement) => ({placement, file: resolvePlacement(placement, root, [])})).filter((w): w is {placement: string; file: string} => !!w.file)
      if (!where.length) continue
      let local: {placement: string; file: string; size: number} | undefined
      for (const w of where) {
        const stat = await fs.stat(w.file).catch(() => undefined)
        if (stat?.isFile()) {
          local = {...w, size: stat.size}
          break
        }
      }
      if (!local) downloads.push({hex, target: where[0].file})
      else if (local.size === head.size && !this.known.has(hex) && !this.refused.has(hex)) uploads.push({item: item.id, hex, size: local.size, file: local.file, placement: serverPlacement(local.placement, spaceFolders.get(String(item.fields.space)))})
    }
    for (const id of this.noRoom.keys()) if (!present.has(id)) this.noRoom.delete(id)

    let downloaded = 0
    let uploaded = 0
    let left = 0
    const transport = new PeerTransport({client: this.deps.client.asPeer(), libraryId: this.deps.lib.libraryId, device: 'this device'})
    await pool(this.deps.concurrency ?? 2, [...downloads.map((d) => async () => ((await this.download(transport, d.hex, d.target, signal)) ? downloaded++ : left++)), ...uploads.map((u) => async () => ((await this.upload(u, signal)) === 'sent' ? uploaded++ : void 0))], signal)
    left += uploads.filter((u) => !this.known.has(u.hex) && !this.refused.has(u.hex) && !this.noRoom.has(u.item)).length
    return {downloaded, uploaded, pending: left}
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
