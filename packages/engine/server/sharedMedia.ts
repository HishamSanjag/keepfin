// Playing a file of a shared space: from this PC when it is kept, else streamed from the server with Range. The server names no file
// extension, so the first bytes say what the file is (the player needs a type).
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import type {PeerMediaSource} from '../library/protocol.js'
import type {SharedClient} from './sharedFetch.js'

type Media = 'audio' | 'video' | 'image' | 'other'

/** A file extension from the first bytes of a file; undefined when they are not recognised. */
export function extensionFromBytes(b: Uint8Array): string | undefined {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (text(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3'
  if (text(0, 4) === 'fLaC') return 'flac'
  if (text(0, 4) === 'OggS') return 'ogg'
  if (text(0, 4) === 'RIFF') return text(8, 12) === 'WAVE' ? 'wav' : text(8, 12) === 'WEBP' ? 'webp' : undefined
  if (text(4, 8) === 'ftyp') return /^M4[AB] /.test(text(8, 12)) ? 'm4a' : 'mp4'
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'png'
  return undefined
}

const fallback = (media: Media) => (media === 'video' ? 'mp4' : media === 'image' ? 'jpg' : 'm4a')

export type SharedMediaDeps = {
  client: SharedClient
  online(): boolean
  /** The kept file of this item, or undefined. */
  kept(hex: string): string | undefined
}

/** The extension of one file: from its own first bytes when it is here, else from the first 16 bytes the server sends. */
export class SharedMedia {
  private readonly names = new Map<string, string>()

  constructor(private readonly deps: SharedMediaDeps) {}

  private async extensionOf(id: string, hex: string, media: Media): Promise<string> {
    const known = this.names.get(hex)
    if (known) return known
    let found: string | undefined
    const file = this.deps.kept(hex)
    if (file) {
      const handle = await fs.open(file, 'r')
      try {
        const bytes = Buffer.alloc(16)
        await handle.read(bytes, 0, 16, 0)
        found = extensionFromBytes(bytes)
      } finally {
        await handle.close()
      }
    } else if (this.deps.online()) {
      const response = await this.deps.client.request('GET', `/v1/revisions/${hex}?item=${encodeURIComponent(id)}`, {headers: {range: 'bytes=0-15'}, timeoutMs: 15_000})
      if (response.status === 200 || response.status === 206) {
        const chunks: Buffer[] = []
        for await (const chunk of response.res) {
          chunks.push(chunk as Buffer)
          if (Buffer.concat(chunks).length >= 16) break
        }
        response.res.destroy()
        found = extensionFromBytes(Buffer.concat(chunks))
      } else response.res.resume()
    }
    const ext = found ?? fallback(media)
    if (found) this.names.set(hex, ext)
    return ext
  }

  /** The source behind `keepfin-media://shared/<id>`: the kept file, else the server (when it answers), else nothing. */
  async source(item: {id: string; hex: string; size: number; media: Media}): Promise<PeerMediaSource | undefined> {
    const file = this.deps.kept(item.hex)
    if (!file && !this.deps.online()) return undefined
    const name = `${item.id}.${await this.extensionOf(item.id, item.hex, item.media).catch(() => fallback(item.media))}`
    if (file) {
      const size = (await fs.stat(file).catch(() => undefined))?.size
      if (size === undefined) return undefined
      return {size, name, open: async (range) => ({status: range ? 206 : 200, stream: createReadStream(file, range ? {start: range.start, end: range.end} : {})})}
    }
    const {client} = this.deps
    return {
      size: item.size,
      name,
      open: async (range) => {
        const response = await client.request('GET', `/v1/revisions/${item.hex}?item=${encodeURIComponent(item.id)}`, {headers: range ? {range: `bytes=${range.start}-${range.end}`} : {}, timeoutMs: 60_000})
        return {status: response.status, stream: response.res}
      },
    }
  }

  /** The source behind `keepfin-media://sharedart/<id>`: the kept cover, else the server's. */
  async art(itemId: string, kept: string | undefined): Promise<PeerMediaSource | undefined> {
    const {client} = this.deps
    if (kept) {
      const handle = await fs.open(kept, 'r')
      const bytes = Buffer.alloc(16)
      await handle.read(bytes, 0, 16, 0).finally(() => handle.close())
      const size = (await fs.stat(kept)).size
      return {size, name: `cover.${extensionFromBytes(bytes) ?? 'jpg'}`, open: async (range) => ({status: range ? 206 : 200, stream: createReadStream(kept, range ? {start: range.start, end: range.end} : {})})}
    }
    if (!this.deps.online()) return undefined
    const path = `/api/v1/sync/shared/art/${encodeURIComponent(itemId)}`
    const head = await client.request('HEAD', path, {timeoutMs: 15_000})
    head.res.resume()
    const size = Number(head.headers['content-length'])
    if (head.status !== 200 || !Number.isSafeInteger(size)) return undefined
    return {
      size,
      name: 'cover.jpg',
      open: async (range) => {
        const response = await client.request('GET', path, {headers: range ? {range: `bytes=${range.start}-${range.end}`} : {}, timeoutMs: 30_000})
        return {status: response.status, stream: response.res}
      },
    }
  }
}
