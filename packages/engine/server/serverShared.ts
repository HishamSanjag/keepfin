// Spaces other people share with this person, on this PC (SERVER-MODE-SPEC 4.3.1): the lists are copied from the server after each pass and
// kept as a read-only snapshot, "Keep on this PC" copies a space's files, and a space the server no longer lists is removed at once.
import type {PeerMediaSource} from '../library/protocol.js'
import type {SharedItemsPage, SharedItemView, SharedSpaceInfo, SharedState} from '../../shared/serverMode.js'
import {fetchSharedArt, fetchSharedFile, type SharedClient} from './sharedFetch.js'
import {SharedMedia} from './sharedMedia.js'
import {hexOf, SharedStore, type WireItem, type WireSpace} from './sharedStore.js'

const PAGE = 2000
const NEEDS_SERVER = 'Needs the server'
/** After a pass that left something out: asked again after 2 s, 4 s … 32 s, then only by the ordinary passes. */
const RETRY_MS = 2000
const RETRIES = 5

export interface ServerSharedDeps {
  /** `<userData>/server-shared`. */
  dir: string
  client: SharedClient
  libraryId: string
  /** The server answered at the last pass (false: offline). */
  reachable(): boolean
  /** The lists or the kept files changed: tell the screens. */
  changed(): void
  log?(level: 'info' | 'warn', line: string): void
  /** Files moved at once (tests: 1). */
  concurrency?: number
  /** Tests make the first retry quick. */
  retryMs?: number
}

export class ServerShared {
  private readonly store: SharedStore
  private readonly media: SharedMedia
  private loaded: Promise<void> | undefined
  private chain: Promise<unknown> = Promise.resolve()
  private byId: Map<string, {item: WireItem; space: string}> | undefined
  private bytesOnDisk = 0
  private last: SharedState | undefined
  private retry: NodeJS.Timeout | undefined
  private retried = 0

  constructor(private readonly deps: ServerSharedDeps) {
    this.store = new SharedStore(deps.dir, deps.libraryId)
    this.media = new SharedMedia({client: deps.client, online: () => deps.reachable(), kept: (hex) => (this.store.hasFile(hex) ? this.store.fileOf(hex) : undefined)})
  }

  private ready = () => (this.loaded ??= this.store.load().then(async () => void (this.bytesOnDisk = await this.store.usedBytes())))

  /** Runs one job at a time: a pass and a "keep" switch never write the same files together. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job)
    this.chain = run.catch(() => undefined)
    return run
  }

  // ------------------------------------------------------------------ what the screens ask

  async state(): Promise<SharedState> {
    await this.ready()
    const {record} = this.store
    const spaces: SharedSpaceInfo[] = []
    for (const space of record.spaces) {
      const kept = record.kept.includes(space.id)
      const items = await this.store.items(space.id)
      const here = items.filter((item) => this.haveFile(item))
      const keptBytes = here.reduce((n, item) => n + item.size, 0)
      spaces.push({...space, kept, keptBytes, offlineReady: kept && items.length > 0 && here.length === items.length})
    }
    return (this.last = {spaces, online: this.deps.reachable(), ...(record.updatedAt ? {updatedAt: record.updatedAt} : {})})
  }

  /** The last state read, with whether the server answers now; undefined before the first read. */
  current(): SharedState | undefined {
    return this.last && {...this.last, online: this.deps.reachable()}
  }

  /** A notice from the server: refreshes at once when its version is not the stored one. */
  async noticed(version: string): Promise<void> {
    await this.ready()
    if (version !== this.store.record.version) await this.refresh(new AbortController().signal)
  }

  /** Bytes of the kept files on this PC: they count as "Always" in what this PC keeps. */
  keptBytes(): number {
    return this.bytesOnDisk
  }

  async items(spaceId: string, after: string | undefined, limit: number): Promise<SharedItemsPage> {
    await this.ready()
    if (!this.store.record.spaces.some((space) => space.id === spaceId)) throw new Error('This space is not shared with you any more.')
    const all = await this.store.items(spaceId)
    const found = after ? all.findIndex((item) => item.id > after) : 0
    const start = found < 0 ? all.length : found
    const take = Math.max(1, Math.min(Number.isFinite(limit) ? Math.trunc(limit) : 500, PAGE))
    const page = all.slice(start, start + take)
    const items = page.map((item): SharedItemView => {
      const {content: _content, ...rest} = item
      return {...rest, kept: this.haveFile(item), ...(item.favorite ? {favorite: true} : {})}
    })
    return {items, ...(start + take < all.length ? {next: page[page.length - 1]?.id} : {}), online: this.deps.reachable()}
  }

  keep(spaceId: string, on: boolean): Promise<SharedState> {
    return this.serial(async () => {
      await this.ready()
      const {record} = this.store
      if (!record.spaces.some((space) => space.id === spaceId)) throw new Error('This space is not shared with you any more.')
      record.kept = [...record.kept.filter((id) => id !== spaceId), ...(on ? [spaceId] : [])]
      await this.store.save()
      this.deps.log?.('info', `shared space "${record.spaces.find((space) => space.id === spaceId)?.name}" ${on ? 'is kept on this PC' : 'is no longer kept on this PC'}`)
      if (!on) await this.prune()
      else void this.refresh(new AbortController().signal)
      this.deps.changed()
      return this.state()
    })
  }

  async favorite(itemId: string, on: boolean): Promise<SharedState> {
    await this.ready()
    await this.ask({op: 'libraryFavorite', ids: [itemId], favorite: on})
    const found = await this.find(itemId)
    if (found) {
      found.item.favorite = on
      await this.store.setItems(found.space, await this.store.items(found.space))
    }
    return this.state()
  }

  async addToPlaylist(itemId: string, playlistId: string): Promise<SharedState> {
    await this.ready()
    await this.ask({op: 'collectionAdd', id: playlistId, ids: [itemId]})
    return this.state()
  }

  /** A request as this person on the server; offline it says so in plain words. */
  private async ask(request: Record<string, unknown>): Promise<void> {
    if (!this.deps.reachable()) throw new Error(NEEDS_SERVER)
    try {
      await this.deps.client.json?.('POST', '/api/v1/request', {json: {request}, timeoutMs: 20_000})
    } catch (error) {
      const status = (error as {status?: number}).status
      throw new Error(status ? (error as Error).message : NEEDS_SERVER)
    }
  }

  // ------------------------------------------------------------------ playback

  /** The source behind `keepfin-media://shared/<id>`. */
  async source(itemId: string): Promise<PeerMediaSource | undefined> {
    await this.ready()
    const found = await this.find(itemId)
    const hex = found && hexOf(found.item.content)
    return found && hex ? this.media.source({id: itemId, hex, size: found.item.size, media: found.item.media}) : undefined
  }

  /** The source behind `keepfin-media://sharedart/<id>`. */
  async art(itemId: string): Promise<PeerMediaSource | undefined> {
    await this.ready()
    const found = await this.find(itemId)
    return found?.item.hasArt ? this.media.art(itemId, this.store.hasArt(itemId) ? this.store.artOf(itemId) : undefined) : undefined
  }

  private async find(itemId: string) {
    if (!this.byId) {
      const index = new Map<string, {item: WireItem; space: string}>()
      for (const space of this.store.record.spaces) for (const item of await this.store.items(space.id)) index.set(item.id, {item, space: space.id})
      this.byId = index
    }
    return this.byId.get(itemId)
  }

  // ------------------------------------------------------------------ the pass

  /** After a sync pass: the lists are brought up to date (a 304 when nothing changed), revoked spaces go, kept spaces get their files. */
  refresh(signal: AbortSignal): Promise<void> {
    return this.serial(async () => {
      await this.ready()
      if (!this.deps.reachable()) return
      let complete = false
      try {
        await this.pull(signal)
        complete = await this.fill(signal)
      } catch (error) {
        if (signal.aborted) return
        this.deps.log?.('warn', `shared spaces could not be refreshed: ${error instanceof Error ? error.message : String(error)}`)
      }
      this.again(complete)
    })
  }

  /** The server may not have a new file ready yet, and its notice comes only once: what was left out is asked for again soon. */
  private again(complete: boolean): void {
    clearTimeout(this.retry)
    if (complete) this.retried = 0
    if (complete || this.retried >= RETRIES) return
    this.retry = setTimeout(() => void this.refresh(new AbortController().signal), (this.deps.retryMs ?? RETRY_MS) * 2 ** this.retried++)
    this.retry.unref?.()
  }

  private async pull(signal: AbortSignal): Promise<void> {
    const {record} = this.store
    const first = record.version === undefined
    const response = await this.deps.client.request('GET', '/api/v1/sync/shared', {headers: first ? {} : {'if-none-match': record.version!}, timeoutMs: 20_000, signal})
    if (response.status === 304) return void response.res.resume()
    if (response.status !== 200) throw new Error(`the server answered ${response.status}`)
    const chunks: Buffer[] = []
    for await (const chunk of response.res) chunks.push(chunk as Buffer)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {version: string; spaces: WireSpace[]}
    const now = new Set(body.spaces.map((space) => space.id))
    const gone = record.spaces.filter((space) => !now.has(space.id))
    for (const space of gone) {
      await this.store.dropItems(space.id)
      this.deps.log?.('info', `"${space.name}" is no longer shared with this person: its list and kept files were removed`)
    }
    for (const space of body.spaces) {
      const items = await this.fetchItems(space.id, signal)
      if (items) await this.store.setItems(space.id, items)
      else (now.delete(space.id), await this.store.dropItems(space.id)) // taken back between the two calls
    }
    record.spaces = body.spaces.filter((space) => now.has(space.id))
    record.kept = record.kept.filter((id) => now.has(id))
    if (record.version !== body.version) this.retried = 0
    record.version = body.version
    record.updatedAt = Date.now()
    this.byId = undefined
    await this.store.save()
    await this.prune()
    this.deps.changed()
  }

  /** Every item of one space; undefined when the server says it is not shared (any more). */
  private async fetchItems(spaceId: string, signal: AbortSignal): Promise<WireItem[] | undefined> {
    const out: WireItem[] = []
    let after: string | undefined
    for (;;) {
      const query = `limit=${PAGE}${after ? `&after=${encodeURIComponent(after)}` : ''}`
      const response = await this.deps.client.request('GET', `/api/v1/sync/shared/${encodeURIComponent(spaceId)}/items?${query}`, {timeoutMs: 60_000, signal})
      if (response.status === 404) return void response.res.resume()
      if (response.status !== 200) throw new Error(`the server answered ${response.status}`)
      const chunks: Buffer[] = []
      for await (const chunk of response.res) chunks.push(chunk as Buffer)
      const page = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {items: WireItem[]; next?: string}
      out.push(...page.items)
      if (!page.next) return out
      after = page.next
    }
  }

  /** The files and covers of the kept spaces that are not here yet; true when every file came. */
  private async fill(signal: AbortSignal): Promise<boolean> {
    const jobs: (() => Promise<unknown>)[] = []
    let complete = true
    for (const spaceId of this.store.record.kept) {
      for (const item of await this.store.items(spaceId)) {
        const hex = hexOf(item.content)
        if (hex && !this.store.hasFile(hex)) jobs.push(async () => void ((await this.download(item, hex, signal)) || (complete = false)))
        if (item.hasArt && !this.store.hasArt(item.id)) jobs.push(() => this.cover(item.id, signal))
      }
    }
    let next = 0
    const worker = async () => {
      while (next < jobs.length) {
        signal.throwIfAborted()
        await jobs[next++]()
      }
    }
    await Promise.all(Array.from({length: Math.min(this.deps.concurrency ?? 2, jobs.length)}, worker))
    if (jobs.length) this.deps.changed()
    return complete
  }

  private async download(item: WireItem, hex: string, signal: AbortSignal): Promise<boolean> {
    if (!(await fetchSharedFile(this.deps.client, hex, item.id, this.store.partOf(hex), this.store.fileOf(hex), signal))) return false
    this.store.noteFile(hex)
    this.bytesOnDisk += item.size
    return true
  }

  private async cover(itemId: string, signal: AbortSignal): Promise<void> {
    if (await fetchSharedArt(this.deps.client, itemId, this.store.artOf(itemId), signal).catch(() => false)) this.store.noteArt(itemId)
  }

  private haveFile(item: WireItem): boolean {
    const hex = hexOf(item.content)
    return !!hex && this.store.hasFile(hex)
  }

  /** Removes the files and covers no kept space names any more (a space taken back, or its switch turned off). */
  private async prune(): Promise<void> {
    const wanted = new Set<string>()
    const wantedArt = new Set<string>()
    for (const spaceId of this.store.record.kept) {
      for (const item of await this.store.items(spaceId)) {
        const hex = hexOf(item.content)
        if (hex) wanted.add(hex)
        wantedArt.add(item.id)
      }
    }
    await this.store.prune(wanted, wantedArt)
    this.bytesOnDisk = await this.store.usedBytes()
  }

  /** Everything copied from the server's shared spaces goes; with rememberKept (Pause) the spaces chosen to be kept come back with the next pass. */
  async clear({rememberKept = false} = {}): Promise<void> {
    await this.serial(async () => (clearTimeout(this.retry), await this.ready(), this.store.clear(rememberKept)))
    this.loaded = undefined
    this.byId = undefined
    this.bytesOnDisk = 0
  }
}
