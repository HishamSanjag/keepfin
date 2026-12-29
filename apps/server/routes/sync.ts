// What an app (a device with a bearer token) does with its library on this server: the segment exchange, files, and change notices.
// The answers match the device protocol of packages/engine/net/server.ts so the app's own sync code runs against them unchanged.
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import {formatBytes} from '../../../packages/shared/contracts.js'
import path from 'node:path'
import {isContent} from '../../../packages/engine/copies/removeChecked.js'
import {DEFAULT_LIMITS, AttemptLimiter, type Limits} from '../../../packages/engine/net/limits.js'
import {frame, frameReader, FrameError, ingestSegment, listSegments, missingFor, parseVector, vectorHeader, vectorOf} from '../../../packages/engine/net/segments.js'
import {targetInside, vectorText, type PersonSyncLibrary, type PersonSyncSource} from '../../../packages/engine/library/personSync.js'
import type {HostShared} from '../../../packages/engine/library/hostShared.js'
import type {Devices} from '../devices.js'
import {HttpError, type RouteContext} from './context.js'
import {artRoute, artTally} from './syncArt.js'
import {receiveFile, sendFile} from './syncFiles.js'

const BASE = '/api/v1/sync'
const SHA = /^[0-9a-f]{64}$/
/** A vector in a request body may be long (one actor per server start that wrote); the URL form stays at the shared limit. */
const BODY_VECTOR_CHARS = 256 * 1024
const MAX_VECTOR_ACTORS = 4096
/** The answer's vector as a header, cut at an entry boundary when it is huge (a shorter vector only makes the device re-send some files). */
export type SyncDeps = {
  devices: Devices
  source: PersonSyncSource
  /** What the person may hold and what they hold now. */
  limits(personId: string): {storageLimit?: number; used: number}
  /** The plain-words refusal when [bytes] more would not fit in the person's library, else undefined. */
  room?(personId: string, bytes: number): string | undefined
  /** Spaces other people share with the person: their files are served by the revisions route with ?item=. */
  shared?: HostShared
  limitOverrides?: Partial<Limits>
  now?: () => number
}

/** The handler for `/api/v1/sync/*`; true when it answered. Only called for bearer requests. */
export function createSyncRoutes(deps: SyncDeps): (ctx: RouteContext) => Promise<boolean> {
  const limits = {...DEFAULT_LIMITS, ...deps.limitOverrides}
  const verifies = new AttemptLimiter(limits.verifiesPerMinute, 60_000, deps.now ?? Date.now)
  const transfers = new Map<string, number>()
  let noteArt: ReturnType<typeof artTally> | undefined // made on the first request, when the logger is known

  const begin = (deviceId: string) => {
    const have = transfers.get(deviceId) ?? 0
    if (have >= limits.transfersPerPeer) throw new HttpError(429, 'Too many transfers at once.')
    transfers.set(deviceId, have + 1)
    return () => void transfers.set(deviceId, Math.max(0, (transfers.get(deviceId) ?? 1) - 1))
  }

  return async (ctx) => {
    if (!ctx.pathname.startsWith(`${BASE}/`)) return false
    const parts = ctx.pathname.slice(BASE.length + 1).split('/')
    const person = ctx.auth.person
    // in the log: admin's device "Hisham"
    const device = deps.devices.get(ctx.auth.sessionId)?.name
    const who = device ? `${person.name}'s device "${device}"` : `a device of ${person.name}`
    const handle = await deps.source.libraryFor(person.id)
    const refuse = (status: number, message: string): never => {
      ctx.log.warn('library', `sync refused for ${who}: ${message}`)
      throw new HttpError(status, message)
    }
    const own = (id: string | undefined): PersonSyncLibrary => {
      if (!handle) return refuse(404, 'You have no library here yet.')
      if (id !== handle.libraryId) return refuse(403, 'That is not your library.')
      return handle
    }

    if (ctx.method === 'GET' && parts[0] === 'hello' && parts.length === 1) {
      const mine = own(handle?.libraryId)
      return ctx.json(200, {serverId: deps.devices.serverId, bootId: deps.devices.bootId, libraryId: mine.libraryId, personId: person.id, limits: deps.limits(person.id), time: Date.now()}), true
    }

    if (parts[0] === 'libraries' && parts[2] === 'segments' && parts.length === 3) {
      const mine = own(parts[1])
      if (ctx.method === 'GET') return await pull(ctx, mine, who, new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('vector') ?? '', limits.maxVectorChars), true
      if (ctx.method === 'POST') return await push(ctx, mine, who), true
    }

    // the same pull with the vector in the body: a vector with many actors does not fit a URL a proxy accepts
    if (parts[0] === 'libraries' && parts[2] === 'segments' && parts[3] === 'pull' && parts.length === 4 && ctx.method === 'POST') {
      const mine = own(parts[1])
      const body = await ctx.readJson()
      if (typeof body.vector !== 'string') throw new HttpError(400, 'The version vector is not valid.')
      return await pull(ctx, mine, who, body.vector, BODY_VECTOR_CHARS), true
    }

    if (parts[0] === 'libraries' && parts[2] === 'art' && parts.length <= 4) {
      const mine = own(parts[1])
      noteArt ??= artTally(ctx.log)
      if (await artRoute(ctx, mine, parts.slice(3), who, noteArt, (bytes) => deps.room?.(person.id, bytes), limits.maxRangeBytes)) return true
    }

    if (parts[0] === 'libraries' && parts[2] === 'checkpoint' && parts.length === 3 && ctx.method === 'GET') {
      own(parts[1])
      // TODO: the store does not hand out its checkpoint parts yet; a new device pulls segments instead.
      throw new HttpError(404, 'No checkpoint is offered yet.')
    }

    if (parts[0] === 'libraries' && parts[2] === 'join' && parts.length === 3 && ctx.method === 'POST') {
      const mine = own(parts[1])
      const body = await ctx.readJson()
      if (typeof body.actor !== 'string' || body.actor.length < 8 || body.actor.length > 64) throw new HttpError(400, 'The actor is not valid.')
      ctx.log.info('library', `${who} joined its library`)
      return ctx.json(200, {ok: true, actor: mine.lib.actor()}), true // a server library does not sign members: the actor is only named
    }

    if (parts[0] === 'libraries' && parts[2] === 'inventory' && parts.length === 3 && ctx.method === 'GET') {
      const mine = own(parts[1])
      const release = begin(ctx.auth.sessionId)
      try {
        return await sendInventory(ctx, mine), true
      } finally {
        release()
      }
    }
    if (parts[0] === 'revisions' && parts.length === 2) {
      const hex = parts[1]
      if (!SHA.test(hex)) throw new HttpError(400, 'The content id is not valid.')
      const itemId = new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('item')
      // an item of someone else's shared space; anything else named here is answered by the person's own library below
      if (itemId && (ctx.method === 'GET' || ctx.method === 'HEAD') && (await sharedFile(ctx, itemId, hex))) return true
      const mine = own(handle?.libraryId)
      if (ctx.method === 'GET' || ctx.method === 'HEAD') {
        const file = await mine.lib.findContent(`sha256:${hex}`)
        if (!file) throw new HttpError(404, 'This file is not in your library.')
        const release = begin(ctx.auth.sessionId)
        try {
          // a device is about to remove its own copy: the name is no proof, the bytes are
          if (ctx.method === 'HEAD' && new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('read') === '1' && !(await isContent(file, `sha256:${hex}`))) {
            ctx.log.warn('files', `"${path.parse(file).name}" is not the file the library knows (changed or damaged); ${who} keeps its own copy`)
            throw new HttpError(404, 'This file was changed or damaged on the server.')
          }
          return await sendFile(ctx.req, ctx.res, file, `"sha256:${hex}"`, limits.maxRangeBytes, undefined, ctx.method === 'GET' ? (sent) => ctx.log.info('files', `sent "${path.parse(sent.file).name}" (${formatBytes(sent.size)}) to ${who}`) : undefined), true
        } finally {
          release()
        }
      }
      if (ctx.method === 'PUT') return await putFile(ctx, mine, hex, who), true
    }
    throw new HttpError(404, 'Not found.')
  }

  /** Sends the file of an item in a space someone shared with the person; false when it is not one they may see. */
  async function sharedFile(ctx: RouteContext, itemId: string, hex: string): Promise<boolean> {
    const caller = {personId: ctx.auth.person.id, role: ctx.auth.person.role}
    const file = await deps.shared?.file(caller, itemId, hex)
    if (!file) return false
    const release = begin(ctx.auth.sessionId)
    try {
      await sendFile(ctx.req, ctx.res, file, `"sha256:${hex}"`, limits.maxRangeBytes)
    } finally {
      release()
    }
    return true
  }

  /** GET segments: the files the device lacks, framed, with this library's vector in a header. */
  async function pull(ctx: RouteContext, mine: PersonSyncLibrary, who: string, text: string, maxChars: number): Promise<void> {
    if (text.length > maxChars) throw new HttpError(414, 'The version vector is too long.')
    const vector = parseVector(text, MAX_VECTOR_ACTORS)
    if (!vector) throw new HttpError(400, 'The version vector is not valid.')
    const release = begin(ctx.auth.sessionId)
    let hold = () => {}
    try {
      await mine.lib.flush()
      hold = (await mine.lib.hold?.()) ?? hold // compaction removes no file while they are listed and sent
      const list = await listSegments(mine.lib.root, mine.lib.records)
      const missing = missingFor(list, vector)
      const {res, req} = ctx
      res.writeHead(200, {'content-type': 'application/x-keepfin-segments', 'cache-control': 'no-store', 'x-keepfin-vector': vectorHeader(vectorOf(list))})
      let closed = false
      req.on('close', () => (closed = true))
      let sent = 0
      for (const segment of missing) {
        if (closed || res.destroyed) break
        const bytes = await fs.readFile(segment.file).catch(() => undefined)
        if (!bytes || bytes.length > limits.maxSegmentBytes) continue
        if (!res.write(frame(bytes))) await new Promise<void>((resolve) => res.once('drain', resolve).once('close', resolve))
        sent++
      }
      res.end()
      if (sent) ctx.log.info('library', ` received ${sent} change${sent === 1 ? '' : 's'}`)
    } finally {
      hold()
      release()
    }
  }

  /** POST segments: each checked and stored, the live library told; refused ones are named, never dropped silently. */
  async function push(ctx: RouteContext, mine: PersonSyncLibrary, who: string): Promise<void> {
    const {req} = ctx
    if (Number(req.headers['content-length'] ?? 0) > limits.maxPushBytes) throw new HttpError(413, 'The push is too large.')
    const release = begin(ctx.auth.sessionId)
    const result = {stored: 0, have: 0, accepted: 0, refused: [] as {segment: number; reason: string}[]}
    let index = 0
    let total = 0
    try {
      const reader = frameReader(limits.maxSegmentBytes, limits.maxPushSegments, async (bytes) => {
        const at = index++
        if (!verifies.take(ctx.auth.sessionId)) throw new HttpError(429, 'Too many segments to check right now.')
        const outcome = await ingestSegment(mine.lib.root, mine.libraryId, bytes, mine.lib.records)
        if (outcome.status === 'rejected') result.refused.push({segment: at, reason: outcome.reason})
        else result[outcome.status]++
      })
      reader.on('data', () => undefined)
      try {
        await new Promise<void>((resolve, reject) => {
          req.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > limits.maxPushBytes) {
              reject(new HttpError(413, 'The push is too large.'))
              req.destroy()
            }
          })
          req.on('error', reject)
          reader.on('error', (error) => reject(error instanceof FrameError ? new HttpError(413, error.message) : error))
          reader.on('end', resolve)
          req.pipe(reader)
        })
      } finally {
        if (result.stored) await mine.lib.rescan() // what arrived is admitted even when the stream broke
      }
    } finally {
      release()
    }
    result.accepted = result.stored + result.have
    if (result.refused.length) ctx.log.warn('library', `sync: ${who} pushed ${result.accepted} segments, ${result.refused.length} refused (${[...new Set(result.refused.map((r) => r.reason))].join(', ')})`)
    else if (result.accepted) ctx.log.info('library', `sync: ${who} pushed ${result.stored} new segments`)
    ctx.json(200, result)
  }

  /** PUT revision: a file a device made, kept only when its hash is right, it fits, and it lands inside the person's own space. */
  async function putFile(ctx: RouteContext, mine: PersonSyncLibrary, hex: string, who: string): Promise<void> {
    const {req, auth} = ctx
    const size = Number(req.headers['content-length'] ?? -1)
    if (!Number.isSafeInteger(size) || size < 0) throw new HttpError(411, 'The size of the file is needed.')
    const rel = new URL(req.url ?? '/', 'http://local').searchParams.get('path')
    const target = targetInside(mine.lib.root, await mine.ownedRoots(), rel, mine.reserved)
    if (!target) {
      ctx.log.warn('library', `sync: ${who} named a path outside its spaces`)
      throw new HttpError(400, 'That path is not inside one of your spaces.')
    }
    const message = deps.room?.(auth.person.id, size)
    if (message) {
      ctx.log.warn('library', `sync: ${who} upload refused, no room`)
      throw new HttpError(507, message)
    }
    if (await mine.lib.findContent(`sha256:${hex}`)) {
      req.resume()
      return ctx.json(200, {stored: false, have: true})
    }
    const release = begin(auth.sessionId)
    try {
      await receiveFile(req, target, hex, size)
      await mine.placed?.(`sha256:${hex}`, path.relative(mine.lib.root, target).split(path.sep).join('/'))
    } catch (error) {
      if (error instanceof HttpError) ctx.log.warn('library', `sync: ${who} upload not kept: ${error.message}`)
      throw error
    } finally {
      release()
    }
    ctx.log.info('library', `sync: ${who} uploaded a file (${size} bytes)`)
    ctx.json(200, {stored: true, have: false, size})
  }
}

/** GET inventory: the folder listing as JSON lines, like the device protocol. */
async function sendInventory(ctx: RouteContext, mine: PersonSyncLibrary): Promise<void> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-sync-inv-'))
  try {
    const done = await mine.lib.scanInventory(path.join(tmp, 'inventory.jsonl'), tmp)
    ctx.res.writeHead(200, {'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-keepfin-complete': done.complete ? '1' : '0', 'x-keepfin-count': String(done.count)})
    const stream = createReadStream(done.file)
    ctx.res.on('close', () => stream.destroy())
    await new Promise<void>((resolve) => {
      stream.on('error', () => (ctx.res.destroy(), resolve()))
      stream.on('end', resolve)
      stream.pipe(ctx.res)
    })
  } finally {
    await fs.rm(tmp, {recursive: true, force: true}).catch(() => undefined)
  }
}
/** Change notices for one socket: the vector now and whenever the library's segments change. Returns how to stop. */
export function watchLibrary(mine: PersonSyncLibrary, send: (text: string) => void): () => void {
  const tell = () => void vectorText(mine.lib).then((vector) => send(JSON.stringify({t: 'segments', library: mine.libraryId, vector})), () => undefined)
  const off = mine.lib.onChange(tell)
  tell()
  return off
}
