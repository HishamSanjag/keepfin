// Resumable uploads: a browser sends a file in chunks into <data>/uploads/<id>.part; when it is whole the host moves it into the space.
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {Transform, type Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {mediaKindOf, type LibraryImportResult} from '../../packages/shared/library.js'
import {inside} from './request-rules.js'
import {HttpError} from './routes/context.js'
import {errorText, formatBytes, quietLogger, type Logger} from './log.js'

const GB = 1024 ** 3
const STALE_MS = 24 * 3600_000
const PER_PERSON = 4
const IN_TOTAL = 32
const SPARE = GB
const MAX_DEPTH = 8
const MAX_EXTRA = 1024 * 1024

type Caller = {personId: string; role: 'owner' | 'person'}

export type UploadHost = {
  spaceFolder(spaceId: string, caller?: Caller): string | undefined
  importUploaded(space: string, file: string, subfolder: string, caller: Caller): Promise<LibraryImportResult>
  /** Throws, in plain words, when the space's owner is at their storage limit. */
  checkRoom?(space: string, caller: Caller, bytes?: number): void
}

type Upload = {id: string; owner: string; space: string; name: string; subfolder: string; size: number; created: number}

/** What a browser learns about a finished upload: no server paths. */
export type UploadResult = {added: string[]; skipped: number; failed: string[]}

export type UploadOptions = {
  /** `<config>/server/uploads` */
  dir: string
  host: UploadHost
  mediaRoot?: string
  /** The biggest file accepted, in bytes (default 20 GB). */
  limitBytes?: number
  now?: () => number
  /** Free bytes on the upload disk (tests stand in for a full disk). */
  freeBytes?: (dir: string) => Promise<number>
  logger?: Logger
  /** The name behind a person id, for the log. */
  personName?: (id: string) => string
}

export type Appended = {offset: number} | {conflict: number} | {done: UploadResult}

const SAFE_CHARS = /[<>:"|?*\\/\u0000-\u001f]/g

/** A file name that stays one plain name on every disk. */
export function safeName(name: unknown): string {
  const clean = typeof name === 'string' ? name.replace(SAFE_CHARS, '_').trim().replace(/[. ]+$/, '') : ''
  if (!clean || clean.length > 255 || clean === '.' || clean === '..') throw new HttpError(400, 'That file name cannot be used.')
  return clean
}

/** The folders of a picked folder's relative path (without the file name), each one plain. */
export function subfolderOf(relativePath: unknown): string {
  if (relativePath === undefined || relativePath === '') return ''
  if (typeof relativePath !== 'string' || relativePath.length > 1000) throw new HttpError(400, 'That folder path cannot be used.')
  const parts = relativePath.split(/[\\/]/).slice(0, -1).filter(Boolean)
  if (parts.length > MAX_DEPTH) throw new HttpError(400, 'That folder is nested too deeply.')
  return parts.map((part) => (part === '.' || part === '..' ? safeName(`_${part}`) : safeName(part).slice(0, 120))).join(path.sep)
}

/** Parses `bytes start-end/total`. */
export function parseRange(header: string | undefined): {start: number; end: number; total: number} | undefined {
  const found = /^bytes (\d{1,15})-(\d{1,15})\/(\d{1,15})$/.exec(header ?? '')
  if (!found) return undefined
  const [start, end, total] = [Number(found[1]), Number(found[2]), Number(found[3])]
  return end >= start && end < total ? {start, end, total} : undefined
}

export class Uploads {
  private readonly open = new Map<string, Upload>()
  private readonly busy = new Set<string>()
  private readonly now: () => number
  private readonly limit: number
  private readonly free: (dir: string) => Promise<number>

  constructor(private readonly options: UploadOptions) {
    this.now = options.now ?? Date.now
    this.limit = options.limitBytes ?? 20 * GB
    this.free = options.freeBytes ?? (async (dir) => {
      const stats = await fsp.statfs(dir)
      return Number(stats.bavail) * Number(stats.bsize)
    })
    fs.mkdirSync(options.dir, {recursive: true})
    this.load()
  }

  private part = (id: string) => path.join(this.options.dir, `${id}.part`)
  private meta = (id: string) => path.join(this.options.dir, `${id}.json`)
  private folder = (id: string) => path.join(this.options.dir, id)

  /** Earlier uploads that were open when the server stopped can be resumed; anything without both files is dropped. */
  private load() {
    for (const file of fs.readdirSync(this.options.dir)) {
      const id = file.endsWith('.json') ? file.slice(0, -5) : undefined
      if (!id || !/^[0-9a-f-]{36}$/.test(id)) continue
      try {
        const upload = JSON.parse(fs.readFileSync(this.meta(id), 'utf8')) as Upload
        fs.statSync(this.part(id))
        this.open.set(id, upload)
      } catch {
        this.discard(id)
      }
    }
    // pieces nothing refers to
    for (const file of fs.readdirSync(this.options.dir)) {
      const id = file.replace(/\.(part|json)$/, '')
      if (!this.open.has(id)) fs.rmSync(path.join(this.options.dir, file), {recursive: true, force: true})
    }
  }

  private discard(id: string) {
    this.open.delete(id)
    this.busy.delete(id)
    for (const target of [this.part(id), this.meta(id), this.folder(id)]) fs.rmSync(target, {recursive: true, force: true})
  }

  private mine(person: string, id: string): Upload {
    const upload = this.open.get(id)
    if (!upload || upload.owner !== person) throw new HttpError(404, 'That upload was not found.')
    return upload
  }

  private received = (id: string) => {
    try {
      return fs.statSync(this.part(id)).size
    } catch {
      return 0
    }
  }

  async create(caller: Caller, input: Record<string, unknown>): Promise<{id: string}> {
    const {host, mediaRoot} = this.options
    const name = safeName(input.name)
    const size = input.size
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1) throw new HttpError(400, 'The file size is not valid.')
    if (!mediaKindOf(name)) throw new HttpError(400, 'That file type cannot be added to the library.')
    if (size > this.limit) throw new HttpError(413, `Files over ${Math.floor(this.limit / GB)} GB cannot be uploaded.`)
    const space = typeof input.space === 'string' ? input.space : ''
    const folder = host.spaceFolder(space, caller)
    if (!folder || (mediaRoot && !inside(mediaRoot, folder))) throw new HttpError(400, 'Choose a space to add this file to.')
    try {
      host.checkRoom?.(space, caller, size)
    } catch (error) {
      throw new HttpError(507, error instanceof Error ? error.message : 'Your library is full.')
    }
    const subfolder = subfolderOf(input.relativePath)
    const all = [...this.open.values()]
    if (all.length >= IN_TOTAL || all.filter((upload) => upload.owner === caller.personId).length >= PER_PERSON) {
      throw new HttpError(429, 'Too many uploads are open. Wait for some to finish.')
    }
    const pending = all.reduce((sum, upload) => sum + Math.max(0, upload.size - this.received(upload.id)), 0)
    if ((await this.free(this.options.dir).catch(() => Infinity)) < size + SPARE + pending) throw new HttpError(507, 'The server does not have enough free space for this file.')
    const id = randomUUID()
    const upload: Upload = {id, owner: caller.personId, space, name, subfolder, size, created: this.now()}
    fs.writeFileSync(this.part(id), '')
    fs.writeFileSync(this.meta(id), JSON.stringify(upload))
    this.open.set(id, upload)
    return {id}
  }

  offset(person: string, id: string): number {
    this.mine(person, id)
    return this.received(id)
  }

  /** Appends one chunk. A chunk that does not start where the file ends is refused with the real offset. */
  async append(caller: Caller, id: string, range: {start: number; end: number; total: number}, body: Readable): Promise<Appended> {
    const upload = this.mine(caller.personId, id)
    if (range.total !== upload.size) throw new HttpError(400, 'The file size does not match.')
    if (this.busy.has(id)) throw new HttpError(409, 'This upload is already receiving data.')
    const have = this.received(id)
    if (range.start !== have) {
      body.resume()
      return {conflict: have}
    }
    this.busy.add(id)
    try {
      const expected = range.end - range.start + 1
      let count = 0
      // only the announced bytes are kept; extra ones are read and dropped so the refusal can still be answered
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          const keep = Math.max(0, Math.min(chunk.length, expected - count))
          count += chunk.length
          if (count > expected + MAX_EXTRA) return done(new HttpError(400, 'The chunk is longer than announced.'))
          done(null, keep === chunk.length ? chunk : chunk.subarray(0, keep))
        },
      })
      // whatever arrived before a dropped connection stays; the browser asks for the offset and goes on from there
      await pipeline(body, limit, fs.createWriteStream(this.part(id), {flags: 'a'}))
      if (count !== expected) throw new HttpError(400, 'The chunk is shorter or longer than announced.')
    } finally {
      this.busy.delete(id)
    }
    const offset = this.received(id)
    if (offset < upload.size) return {offset}
    return {done: await this.finish(caller, upload)}
  }

  private async finish(caller: Caller, upload: Upload): Promise<UploadResult> {
    this.busy.add(upload.id)
    const file = path.join(this.folder(upload.id), upload.name)
    try {
      await fsp.mkdir(this.folder(upload.id))
      await fsp.rename(this.part(upload.id), file)
      const result = await this.options.host.importUploaded(upload.space, file, upload.subfolder, caller)
      const outcome = {added: result.added, skipped: result.duplicates.length, failed: result.failed.map((one) => one.message)}
      const log = this.options.logger ?? quietLogger
      const what = `"${upload.name}" (${formatBytes(upload.size)}) to space ${upload.space} by ${this.options.personName?.(caller.personId) ?? caller.personId}`
      if (outcome.failed.length) log.warn('upload', `upload failed: ${what}: ${outcome.failed.join('; ')}`)
      else log.info('upload', `upload done: ${what}${outcome.skipped ? ' (already in the library)' : ''}`)
      return outcome
    } catch (error) {
      ;(this.options.logger ?? quietLogger).warn('upload', `upload failed: "${upload.name}" to space ${upload.space}: ${errorText(error)}`)
      throw error
    } finally {
      this.discard(upload.id)
    }
  }

  cancel(person: string, id: string) {
    this.mine(person, id)
    this.discard(id)
  }

  /** Removes unfinished uploads untouched for a day. */
  sweep() {
    const limit = this.now() - STALE_MS
    for (const upload of [...this.open.values()]) {
      let touched = upload.created
      try {
        touched = Math.max(touched, fs.statSync(this.part(upload.id)).mtimeMs)
      } catch {
        // no part file: nothing left to wait for
        touched = 0
      }
      if (touched < limit && !this.busy.has(upload.id)) this.discard(upload.id)
    }
  }

  /** Sweeps now and then every hour; returns the stop function. */
  startSweeping(): () => void {
    this.sweep()
    const timer = setInterval(() => this.sweep(), 3600_000)
    timer.unref()
    return () => clearInterval(timer)
  }
}
