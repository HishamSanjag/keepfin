// A person's download history (FILES-AND-PLACES section 7): every finished, failed or cancelled download, from the server itself and from
// every device, kept by the server so each device shows the same list. Removing a record leaves a tombstone, so it goes from every
// device; removing history never touches a file. The client half (`HistoryClient`) is what the Windows app runs against the server.
import path from 'node:path'
import type {DownloadRecord, HistoryRow} from '../../shared/devices.js'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import type {ServerClient} from './serverClient.js'
import {wirePlatform} from '../words.js'

const MAX_RECORDS = 5000
/** The most records one POST may carry (the server's limit). */
export const HISTORY_BATCH = 200
const TERMINAL = new Set(['completed', 'failed', 'cancelled'])
const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.length > 0 ? value.slice(0, max) : undefined)
const count = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined)

/** A record from outside (a device's body), checked field by field; undefined when it is not one. */
export function cleanRecord(raw: unknown): DownloadRecord | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const id = text(r.id, 100)
  const url = text(r.url, 4096)
  const ranOn = text(r.ranOn, 120)
  const finishedAt = count(r.finishedAt)
  if (!id || !/^[\w.:-]+$/.test(id) || !url || !ranOn || finishedAt === undefined) return undefined
  if (typeof r.state !== 'string' || !TERMINAL.has(r.state) || (r.where !== 'server' && r.where !== 'device')) return undefined
  const record: DownloadRecord = {id, url, state: r.state as DownloadRecord['state'], where: r.where, ranOn, finishedAt}
  const title = text(r.title, 500)
  if (title) record.title = title
  const picture = text(r.picture, 200)
  if (picture) record.picture = picture
  const label = text(r.label, 120)
  if (label) record.label = label
  if (r.kind === 'video' || r.kind === 'audio' || r.kind === 'gallery') record.kind = r.kind
  const size = count(r.size)
  if (size !== undefined) record.size = size
  const error = text(r.error, 1000)
  if (error) record.error = error
  if (r.platform === 'windows' || r.platform === 'macos' || r.platform === 'android') record.platform = r.platform
  const startedAt = count(r.startedAt)
  if (startedAt !== undefined) record.startedAt = startedAt
  const itemId = text(r.itemId, 100)
  if (itemId) record.itemId = itemId
  return record
}

type Stored = DownloadRecord & {seq: number; removed?: true}
type File = {v: 1; seq: number; records: Stored[]}

/** One person's history on the server: a change counter, so a device asks for what is new since the last one it saw. */
export class HistoryStore {
  private records = new Map<string, Stored>()
  private seq = 0
  private tail: Promise<unknown> = Promise.resolve()

  private constructor(private readonly file: string) {}

  static async open(file: string): Promise<HistoryStore> {
    const store = new HistoryStore(file)
    const saved = await readJson<File>(file).catch(() => undefined)
    if (saved?.v === 1 && Array.isArray(saved.records)) {
      store.seq = typeof saved.seq === 'number' ? saved.seq : 0
      for (const record of saved.records) if (record && typeof record.id === 'string') store.records.set(record.id, record)
    }
    return store
  }

  get cursor(): number {
    return this.seq
  }

  /**
   * A device's records: a new id is added; the same id replaces the record when it ended again later in another state (a failed download
   * that worked on Retry). A tombstone stays a tombstone. Returns how many were written.
   */
  async add(records: DownloadRecord[]): Promise<number> {
    let added = 0
    for (const record of records) {
      const had = this.records.get(record.id)
      // the same state again changes nothing, unless it now names the item it became (its picture on other devices)
      const same = had && had.state === record.state && (!!had.itemId || !record.itemId)
      if (had?.removed || (had && (same || record.finishedAt < had.finishedAt))) continue
      this.records.set(record.id, {...record, seq: ++this.seq})
      added++
    }
    if (added) await this.save()
    return added
  }

  /** A record that may change (a server download run again): replaces the same id unless that is the same state or removed. True when written. */
  async put(record: DownloadRecord): Promise<boolean> {
    const had = this.records.get(record.id)
    if (had?.removed || (had && had.state === record.state)) return false
    this.records.set(record.id, {...record, seq: ++this.seq})
    await this.save()
    return true
  }

  /** Removes one from every device; false when there is no such record (a record never seen is remembered as removed anyway). */
  async remove(id: string): Promise<boolean> {
    const had = this.records.get(id)
    if (had?.removed) return true
    const gone: Stored = {...(had ?? {id, url: '-', where: 'device', ranOn: '-', state: 'cancelled', finishedAt: 0}), removed: true, seq: ++this.seq}
    this.records.set(id, gone)
    await this.save()
    return !!had
  }

  /** What changed after [since] (a tombstone is `{id, removed: true}` only), oldest change first. */
  since(since: number): {cursor: number; records: (DownloadRecord | {id: string; removed: true})[]} {
    const out = [...this.records.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq)
    return {cursor: this.seq, records: out.map((r) => (r.removed ? {id: r.id, removed: true as const} : stripSeq(r)))}
  }

  get(id: string): DownloadRecord | undefined {
    const found = this.records.get(id)
    return found && !found.removed ? stripSeq(found) : undefined
  }

  private save(): Promise<void> {
    if (this.records.size > MAX_RECORDS) {
      // the oldest changes go first (tombstones are small, so they stay longest through newer sequence numbers)
      const drop = [...this.records.values()].sort((a, b) => a.seq - b.seq).slice(0, this.records.size - MAX_RECORDS)
      for (const record of drop) this.records.delete(record.id)
    }
    const run = this.tail.then(() => writeJsonAtomic(this.file, {v: 1, seq: this.seq, records: [...this.records.values()]} satisfies File))
    this.tail = run.catch(() => undefined)
    return run
  }
}

function stripSeq(record: Stored): DownloadRecord {
  const {seq: _seq, removed: _removed, ...rest} = record
  return rest
}

/** Every person's history, one file each under [dir]. */
export class HistoryBook {
  private readonly stores = new Map<string, Promise<HistoryStore>>()

  constructor(private readonly dir: string) {}

  of(personId: string): Promise<HistoryStore> {
    let found = this.stores.get(personId)
    if (!found) {
      found = HistoryStore.open(path.join(this.dir, `${personId.replace(/[^\w-]/g, '_')}.json`))
      this.stores.set(personId, found)
    }
    return found
  }
}

// ---- the app's half ---------------------------------------------------------------------------------------------------------

/**
 * [sent]: ids this PC sent; [states]: the state each was last sent in (a download sent as failed is sent again when Retry makes it work);
 * [owed]: removals the server has not heard of yet (kept across restarts).
 */
type ClientFile = {v: 1; since: number; cursor: number; startedAt: number; sent: string[]; states?: Record<string, string>; owed?: string[]; rows: (DownloadRecord & {removed?: true})[]}

/** The fields of a local download this needs (a contracts `Job` has them); [itemId]: the library item it became, for its picture on other devices. */
export type LocalDownload = {id: string; url: string; title?: string; label?: string; kind?: 'video' | 'audio' | 'gallery'; status: string; error?: string; totalBytes?: number; expectedSize?: number; fileSize?: number; createdAt?: number; startedAt?: number; completedAt?: number; itemId?: string}

export interface HistoryClientDeps {
  file: string
  client: Pick<ServerClient, 'json'>
  reachable(): boolean
  /** The name this PC goes by in the history. */
  deviceName: string
  changed(): void
  log?(level: 'info' | 'warn' | 'error', line: string): void
  now?: () => number
  /** Another device removed records this PC holds a row for (its own downloads, or [owns]): their rows go here too (the files are never touched). */
  removedElsewhere?(ids: string[]): void
  /** A record that is a server download this PC asked for. */
  owns?(id: string): boolean
}

/** Sends this PC's finished downloads to the server, keeps a copy of the person's history and removes records everywhere. */
export class HistoryClient {
  private busy: Promise<void> | undefined
  private again = false

  private constructor(
    private readonly deps: HistoryClientDeps,
    private data: ClientFile,
    private readonly pending = new Map<string, DownloadRecord>(),
  ) {}

  static async open(deps: HistoryClientDeps): Promise<HistoryClient> {
    const saved = await readJson<ClientFile>(deps.file).catch(() => undefined)
    const data: ClientFile = saved?.v === 1 ? saved : {v: 1, since: 0, cursor: 0, startedAt: (deps.now ?? Date.now)(), sent: [], rows: []}
    return new HistoryClient(deps, data)
  }

  /** The history, newest first, tombstones left out. */
  list(): HistoryRow[] {
    const sent = new Set(this.data.sent)
    return this.data.rows
      .filter((row) => !row.removed)
      .map((row) => ({...row, mine: sent.has(row.id) || undefined}))
      .sort((a, b) => b.finishedAt - a.finishedAt)
  }

  /** True when this PC sent the record or removed it, or another device removed one of this PC's server downloads. */
  sentHere(id: string): boolean {
    return this.data.sent.includes(id)
  }

  /** Finished local downloads (after this one started keeping history) are sent once per state they end in; sent now when the server is reachable. */
  async note(jobs: LocalDownload[]): Promise<void> {
    const sent = new Set(this.data.sent)
    const states = this.data.states ?? {}
    let fresh = false
    for (const job of jobs) {
      // only a download that finished well has completedAt; a failed or cancelled one counts from when it started
      const at = job.completedAt ?? job.startedAt ?? job.createdAt
      if (!TERMINAL.has(job.status) || !at || at < this.data.startedAt) continue
      // sent already in this state (or sent before states were kept), or waiting to be sent in it; a finished one is sent once more
      // when the library item it became is known (its picture on other devices)
      const state = job.status === 'completed' && job.itemId ? 'completed:item' : job.status
      if (sent.has(job.id) && (states[job.id] === undefined || states[job.id] === state)) continue
      const waiting = this.pending.get(job.id)
      if (waiting && waiting.state === job.status && (!!waiting.itemId || !job.itemId)) continue
      const size = job.fileSize ?? job.totalBytes ?? job.expectedSize
      const item = job.status === 'completed' && job.itemId ? {itemId: job.itemId, picture: `item:${job.itemId}`} : {}
      this.pending.set(job.id, {id: job.id, url: job.url, title: job.title && job.title !== job.url ? job.title : undefined, label: job.label, ...(job.kind ? {kind: job.kind} : {}), ...item, size, state: job.status as DownloadRecord['state'], error: job.error, where: 'device', ranOn: this.deps.deviceName, platform: wirePlatform(), startedAt: job.startedAt ?? job.createdAt, finishedAt: job.completedAt ?? (this.deps.now ?? Date.now)()})
      fresh = true
    }
    if (fresh) await this.sync()
  }

  /** Sends what is waiting and takes what is new; one at a time, and a request made meanwhile runs once more after. */
  sync(): Promise<void> {
    if (this.busy) {
      this.again = true
      return this.busy
    }
    this.busy = this.run().finally(() => {
      this.busy = undefined
      if (this.again) {
        this.again = false
        void this.sync()
      }
    })
    return this.busy
  }

  /** Removes one from the person's history on every device (the files are never touched). */
  async remove(id: string): Promise<void> {
    this.pending.delete(id)
    const row = this.data.rows.find((r) => r.id === id)
    if (row) row.removed = true
    if (!this.data.sent.includes(id)) this.data.sent.push(id) // never sent after it was removed
    const states = (this.data.states ??= {})
    delete states[id]
    // owed until the server hears of it, kept on disk so a restart does not forget it
    this.data.owed = [...new Set([...(this.data.owed ?? []), id])]
    await this.save()
    this.deps.changed()
    if (!this.deps.reachable()) return
    try {
      await this.deps.client.json('DELETE', `/v1/history/${encodeURIComponent(id)}`, {timeoutMs: 15_000})
      this.data.owed = this.data.owed.filter((other) => other !== id)
      await this.save()
      this.deps.log?.('info', 'a download was removed from the history on the server')
    } catch {
      // sent on the next sync
    }
  }

  private async run(): Promise<void> {
    if (!this.deps.reachable()) return
    try {
      // the server takes at most 200 records a request: a long time offline is sent in batches
      const records = [...this.pending.values()]
      for (let start = 0; start < records.length; start += HISTORY_BATCH) {
        const batch = records.slice(start, start + HISTORY_BATCH)
        await this.deps.client.json('POST', '/v1/history', {json: {records: batch}, timeoutMs: 20_000})
        const states = (this.data.states ??= {})
        for (const record of batch) {
          if (this.pending.get(record.id) === record) this.pending.delete(record.id)
          if (!this.data.sent.includes(record.id)) this.data.sent.push(record.id)
          states[record.id] = record.state === 'completed' && record.itemId ? 'completed:item' : record.state
        }
      }
      for (const id of [...(this.data.owed ?? [])]) {
        await this.deps.client.json('DELETE', `/v1/history/${encodeURIComponent(id)}`, {timeoutMs: 15_000})
        this.data.owed = (this.data.owed ?? []).filter((other) => other !== id)
      }
      const got = await this.deps.client.json<{cursor: number; records: (DownloadRecord & {removed?: true})[]}>('GET', `/v1/history?since=${this.data.since}`, {timeoutMs: 20_000})
      const byId = new Map(this.data.rows.map((row) => [row.id, row]))
      const mine = new Set(this.data.sent)
      const goneHere: string[] = []
      for (const record of got.records) {
        if (record.removed) {
          byId.delete(record.id)
          // one of this PC's rows, removed on another device: its row here goes too
          if (mine.has(record.id)) goneHere.push(record.id)
          else if (this.deps.owns?.(record.id)) {
            goneHere.push(record.id)
            // kept, so a server download still running leaves the list when it ends (and after a restart)
            this.data.sent.push(record.id)
          }
        } else byId.set(record.id, record)
      }
      if (goneHere.length) this.deps.removedElsewhere?.(goneHere)
      this.data.rows = [...byId.values()].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 2000)
      this.data.since = got.cursor
      await this.save()
      this.deps.changed()
    } catch (error) {
      this.deps.log?.('warn', `the download history could not be synced with the server: ${error instanceof Error ? error.message : 'no answer'}`)
    }
  }

  private save(): Promise<void> {
    this.data.sent = this.data.sent.slice(-5000)
    if (this.data.states) {
      const keep = new Set(this.data.sent)
      for (const id of Object.keys(this.data.states)) if (!keep.has(id)) delete this.data.states[id]
    }
    return writeJsonAtomic(this.deps.file, this.data)
  }
}
