// Sends files from the browser to Keepfin Server in chunks and keeps the list the progress panel shows.
// A dropped connection resumes from where the server says the file ends.

export type Sendable = {name: string; size: number; slice(start: number, end: number): Blob}
export type Candidate = {file: Sendable; /** "Folder/sub/name.mp3" for a picked folder. */ relativePath?: string}

export type UploadState = 'waiting' | 'sending' | 'resuming' | 'done' | 'failed' | 'cancelled'
export type UploadItem = {
  key: number
  space: string
  name: string
  size: number
  sent: number
  state: UploadState
  /** A plain sentence when it failed. */
  error?: string
  /** What the host did with a finished file. */
  added?: number
  skipped?: number
}

export type UploaderOptions = {
  fetch: typeof fetch
  chunkSize?: number
  concurrency?: number
  /** Milliseconds to wait before try number n (1-based) after a network failure. */
  retryDelay?: (attempt: number) => number
  maxRetries?: number
  /** Called when every file has finished, failed or been cancelled. */
  onIdle?: (items: UploadItem[]) => void
}

const MB = 1024 * 1024
const BASE = '/api/v1/uploads'

class Cancelled extends Error {}
class Refused extends Error {}

async function readJson(response: Response): Promise<Record<string, any>> {
  try {
    return (await response.json()) as Record<string, any>
  } catch {
    return {}
  }
}

export class Uploader {
  private items: UploadItem[] = []
  private sources = new Map<number, Candidate>()
  private ids = new Map<number, string>()
  private aborts = new Map<number, AbortController>()
  private running = 0
  private seq = 0
  private readonly listeners = new Set<() => void>()
  private readonly chunk: number
  private readonly parallel: number
  private readonly delay: (attempt: number) => number
  private readonly retries: number

  constructor(private readonly options: UploaderOptions) {
    this.chunk = options.chunkSize ?? 8 * MB
    this.parallel = options.concurrency ?? 3
    this.delay = options.retryDelay ?? ((attempt) => Math.min(30_000, 1000 * 2 ** (attempt - 1)))
    this.retries = options.maxRetries ?? 6
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getSnapshot = () => this.items

  private set(key: number, change: Partial<UploadItem>) {
    this.items = this.items.map((item) => (item.key === key ? {...item, ...change} : item))
    this.listeners.forEach((listener) => listener())
  }
  private item = (key: number) => this.items.find((item) => item.key === key)!

  add(space: string, candidates: Candidate[]) {
    const fresh = candidates.map((candidate): UploadItem => {
      const key = ++this.seq
      this.sources.set(key, candidate)
      return {key, space, name: candidate.file.name, size: candidate.file.size, sent: 0, state: 'waiting'}
    })
    if (!fresh.length) return
    // a new batch starts a clean list once the earlier one is all over
    const idle = this.items.every((item) => this.finished(item))
    this.items = idle ? fresh : [...this.items, ...fresh]
    this.listeners.forEach((listener) => listener())
    this.pump()
  }

  /** Stops a file that is waiting or sending and removes what the server holds for it. */
  cancel(key: number) {
    const item = this.items.find((one) => one.key === key)
    if (!item || this.finished(item)) return
    this.set(key, {state: 'cancelled'})
    this.aborts.get(key)?.abort()
    const id = this.ids.get(key)
    if (id) void this.options.fetch(`${BASE}/${id}`, {method: 'DELETE'}).catch(() => {})
    this.settle(key)
  }

  /** Removes finished rows from the panel. */
  clearFinished() {
    this.items = this.items.filter((item) => !this.finished(item))
    this.listeners.forEach((listener) => listener())
  }

  private finished = (item: UploadItem) => item.state === 'done' || item.state === 'failed' || item.state === 'cancelled'

  private pump() {
    while (this.running < this.parallel) {
      const next = this.items.find((item) => item.state === 'waiting')
      if (!next) break
      this.running++
      this.set(next.key, {state: 'sending'})
      void this.send(next.key).finally(() => {
        this.running--
        this.pump()
      })
    }
    if (!this.running && this.items.length && this.items.every((item) => this.finished(item))) this.options.onIdle?.(this.items)
  }

  private settle(key: number) {
    this.sources.delete(key)
    this.ids.delete(key)
    this.aborts.delete(key)
  }

  private async send(key: number) {
    const {fetch} = this.options
    const source = this.sources.get(key)!
    const controller = new AbortController()
    this.aborts.set(key, controller)
    const {signal} = controller
    const size = source.file.size
    const cancelled = () => this.item(key).state === 'cancelled'
    try {
      const created = await fetch(BASE, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({space: this.item(key).space, name: source.file.name, size, relativePath: source.relativePath}),
        signal,
      })
      const made = await readJson(created)
      if (!created.ok || typeof made.id !== 'string') throw new Refused(typeof made.error === 'string' ? made.error : 'The server could not take this file.')
      const id = made.id
      this.ids.set(key, id)
      if (cancelled()) throw new Cancelled()
      let offset = 0
      let failures = 0
      while (offset < size) {
        const end = Math.min(offset + this.chunk, size)
        let response: Response
        try {
          response = await fetch(`${BASE}/${id}`, {
            method: 'PUT',
            headers: {'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${offset}-${end - 1}/${size}`},
            body: source.file.slice(offset, end),
            signal,
          })
        } catch (error) {
          if (cancelled()) throw new Cancelled()
          if (++failures > this.retries) throw new Refused('The connection to the server was lost.')
          this.set(key, {state: 'resuming'})
          await new Promise((resolve) => setTimeout(resolve, this.delay(failures)))
          if (cancelled()) throw new Cancelled()
          // the server knows how much of the file it really has
          const where = await fetch(`${BASE}/${id}`, {method: 'HEAD', signal}).catch(() => undefined)
          const known = Number(where?.headers.get('Upload-Offset'))
          if (where?.ok && Number.isFinite(known)) offset = known
          this.set(key, {state: 'sending', sent: offset})
          continue
        }
        failures = 0
        const body = await readJson(response)
        if (response.status === 409 && typeof body.offset === 'number') {
          offset = body.offset
          this.set(key, {sent: offset})
          continue
        }
        if (!response.ok) throw new Refused(typeof body.error === 'string' ? body.error : 'The server could not take this file.')
        if (body.done) {
          this.set(key, {state: 'done', sent: size, added: body.added?.length ?? 0, skipped: body.skipped ?? 0, error: body.failed?.length ? 'The server could not add this file.' : undefined})
          return
        }
        offset = typeof body.offset === 'number' ? body.offset : end
        this.set(key, {sent: offset})
      }
    } catch (error) {
      if (cancelled()) return
      this.set(key, {state: 'failed', error: error instanceof Refused ? error.message : 'This file could not be uploaded.'})
      const id = this.ids.get(key)
      if (id) void fetch(`${BASE}/${id}`, {method: 'DELETE'}).catch(() => {})
    } finally {
      this.settle(key)
    }
  }
}
