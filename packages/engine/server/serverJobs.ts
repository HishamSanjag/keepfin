// Downloads this computer asks its Keepfin Server to make (spec 3): the "Download on..." request of the device protocol, sent to the server.
// Each request is written to disk with its request id before it is sent and resent until the server answers; after a timeout the server
// is asked about that id first, so one link is never downloaded twice. The server's view of each job is shown as a row in the downloads.
import type {RemoteJobRow} from '../../shared/devices.js'
import {collect, PeerHttpError} from '../net/client.js'
import {isTerminalJob, OutgoingJobs, type OutgoingJob} from '../net/jobs.js'
import type {RemoteJobView} from '../manager.js'
import {HistoryClient, type LocalDownload} from './serverHistory.js'
import type {HistoryRow} from '../../shared/devices.js'
import type {ServerClient} from './serverClient.js'
import {words} from '../words.js'

export const SERVER_JOBS_DEVICE = 'server'

/** One download for the server: the link, how to save it, and what goes with it. */
export type ServerDownload = {url: string; format: unknown; options?: unknown; space?: string; musicVideo?: boolean; joinPlaylist?: string}

type Answer = {view?: RemoteJobView; refused?: {error: string; message: string}}

/** What a server download can be asked to do from its row. here: stop waiting and download it on this PC. */
export type ServerJobAction = 'pause' | 'resume' | 'cancel' | 'retry' | 'here'

/** Where a finished download's file is on this PC: here, coming down (with how far), or only on the server (it is not kept here). */
export type Placement = {state: 'here' | 'server'} | {state: 'coming'; percent?: number}

export interface ServerJobsDeps {
  file: string
  client: Pick<ServerClient, 'json'> & Partial<Pick<ServerClient, 'request'>>
  /** Where the item's file is on this PC (the narrow read of the files that come down); without it a finished row says Saved. */
  placement?(itemId: string): Placement | undefined
  /** Starts the same download on this PC ("Download on this PC instead"). */
  downloadHere?(download: ServerDownload): Promise<void>
  /** The server answered hello a moment ago. */
  reachable(): boolean
  serverName: string
  /** A job finished here on the server: its library item is one this computer asked for (the keep rules put those first). */
  noteItem?(itemId: string): Promise<unknown>
  /** A row changed. */
  changed(): void
  log?(level: 'info' | 'warn' | 'error', line: string): void
  pollMs?: number
  /** The name this PC goes by in the history of the person's other devices. */
  deviceName?: string
  /** Another device removed some of this PC's own downloads from the history. */
  removedElsewhere?(ids: string[]): void
}

/** The history kept beside the outgoing jobs' file. */
export const historyFileOf = (file: string) => file.replace(/\.json$/, '') + '-history.json'

export class ServerJobs {
  private timer: NodeJS.Timeout | undefined
  private readonly unsure = new Set<string>()
  private busy = false
  private readonly inflight = new Set<string>()

  private constructor(
    private readonly deps: ServerJobsDeps,
    private readonly out: OutgoingJobs,
    private readonly history: HistoryClient,
  ) {}

  static async open(deps: ServerJobsDeps): Promise<ServerJobs> {
    const out = await OutgoingJobs.open(deps.file)
    let jobs: ServerJobs | undefined
    const history = await HistoryClient.open({
      file: historyFileOf(deps.file),
      client: deps.client,
      reachable: deps.reachable,
      deviceName: deps.deviceName ?? words.ThisPc,
      changed: deps.changed,
      log: deps.log,
      owns: (id) => !!out.get(id),
      removedElsewhere: (ids) => void jobs?.forget(ids),
    })
    jobs = new ServerJobs(deps, out, history)
    // a server download's record is never sent by this PC, so one counted as sent was removed from the history (here or elsewhere)
    for (const job of out.list()) if (history.sentHere(job.requestId)) await out.dismiss(job.requestId)
    if (jobs.open().length) jobs.arm()
    return jobs
  }

  /** Records removed from the history on another device: a finished server download this PC asked for leaves its list, this PC's own downloads leave the queue. */
  private async forget(ids: string[]): Promise<void> {
    const here = ids.filter((id) => !this.out.get(id))
    if (here.length) this.deps.removedElsewhere?.(here)
    for (const id of ids) await this.out.dismiss(id)
    this.deps.changed()
  }

  /** True when a new download goes to the server: it is reachable and the person did not ask for this computer to download. */
  usable(downloadHere: boolean): boolean {
    return !downloadHere && this.deps.reachable()
  }

  /** Normal rows: the server's job as a download here, with where it is now (working there, waiting for the server, coming to this PC, here). */
  rows(): RemoteJobRow[] {
    const reachable = this.deps.reachable()
    return this.out.list().filter((j) => !j.movedHere).slice(0, 100).map((j) => {
      const done = j.state === 'completed'
      const placed = done && j.itemId ? this.deps.placement?.(j.itemId) : undefined
      const stage: RemoteJobRow['stage'] = !isTerminalJob(j.state) ? (reachable ? 'working' : 'waiting') : done && placed?.state === 'coming' ? 'coming' : done ? 'saved' : undefined
      return {
        requestId: j.requestId, deviceId: SERVER_JOBS_DEVICE, deviceName: this.deps.serverName, url: j.url, state: j.state, percent: j.percent, title: j.title, label: j.label, speed: j.speed, eta: j.eta, totalBytes: j.totalBytes, error: j.error, createdAt: j.createdAt,
        runsOn: 'server', stage, picture: j.picture, kind: j.kind, provider: j.provider, itemId: j.itemId, space: j.spaceName, finishedAt: j.finishedAt, job: j.job,
        ...(placed?.state === 'coming' && placed.percent !== undefined ? {comingPercent: placed.percent} : {}),
        ...(placed?.state === 'here' || (done && !this.deps.placement) ? {fileHere: true} : {}),
      }
    })
  }

  /** Pause, resume, cancel or run again on the server; here takes the download to this PC (the server is asked to drop its copy when it can be reached). */
  async act(requestId: string, action: ServerJobAction): Promise<void> {
    const job = this.out.get(requestId)
    if (!job) throw new Error('That download is not in the list any more.')
    if (action === 'here') {
      if (isTerminalJob(job.state) || !this.deps.downloadHere) throw new Error(`This download cannot be moved to ${words.thisPc}.`)
      await this.deps.downloadHere({url: job.url, format: job.format, options: job.options, space: job.space, musicVideo: job.musicVideo, joinPlaylist: job.joinPlaylist})
      await this.out.update(requestId, {state: 'cancelled', movedHere: true, cancelPending: true})
      this.deps.log?.('info', 'a download that waited for the server now runs on this PC')
      this.deps.changed()
      void this.dropOnServer(requestId)
      this.arm()
      return
    }
    if (!this.deps.reachable()) throw new Error('Your server cannot be reached right now.')
    try {
      const answer = await this.deps.client.json<{view?: RemoteJobView}>('POST', `/v1/jobs/${requestId}/${action}`, {timeoutMs: 15_000})
      if (action === 'retry') await this.out.reopen(requestId, {state: 'queued', percent: 0})
      if (answer.view) await this.applyView(requestId, answer.view)
    } catch (error) {
      if (error instanceof PeerHttpError && error.status === 404 && action === 'cancel') await this.out.update(requestId, {state: 'cancelled'}) // the server never had it
      else throw error instanceof PeerHttpError ? new Error(error.message) : error
    }
    this.deps.log?.('info', `a download on the server was told to ${action}`)
    this.deps.changed()
    this.arm()
  }

  /** The picture of a server download as a data: URL (kept for later rows). */
  async picture(requestId: string): Promise<string | undefined> {
    const have = this.pictures.get(requestId)
    if (have) return have
    const job = this.out.get(requestId)
    // a download another device asked for (a history record) is asked of the server too; one of this PC's without a picture is not
    if ((job && !job.picture) || !/^[0-9a-f-]{36}$/i.test(requestId) || !this.deps.reachable() || !this.deps.client.request) return undefined
    try {
      const response = await this.deps.client.request('GET', `/v1/jobs/${requestId}/picture`, {timeoutMs: 15_000})
      if (response.status !== 200) {
        response.res.resume()
        return undefined
      }
      const bytes = await collect(response.res, 2 * 1024 * 1024)
      const url = `data:${String(response.headers['content-type'] ?? 'image/jpeg').split(';')[0]};base64,${bytes.toString('base64')}`
      if (this.pictures.size >= 100) this.pictures.delete(this.pictures.keys().next().value!)
      this.pictures.set(requestId, url)
      return url
    } catch {
      return undefined
    }
  }

  private readonly pictures = new Map<string, string>()
  /** Owed cancels already written to the log (said once, retried on every tick). */
  private readonly owedSaid = new Set<string>()

  /** Asks the server to cancel a download that now runs here; kept and asked again when the server cannot be reached. */
  private async dropOnServer(requestId: string): Promise<void> {
    if (!this.deps.reachable()) return
    try {
      await this.deps.client.json('POST', `/v1/jobs/${requestId}/cancel`, {timeoutMs: 15_000})
    } catch (error) {
      // done only when the server no longer has it (404) or it cannot change any more (409: it ended); anything else is asked again
      if (!(error instanceof PeerHttpError) || (error.status !== 404 && error.status !== 409)) {
        if (!this.owedSaid.has(requestId)) this.deps.log?.('warn', `a download moved to this PC is still to be cancelled on the server (${error instanceof Error ? error.message : String(error)})`)
        this.owedSaid.add(requestId)
        return
      }
    }
    this.owedSaid.delete(requestId)
    await this.out.dismiss(requestId)
  }

  /** The requests the app makes about server downloads and the history (`serverJobAct`, `serverHistory`, `serverHistoryRemove`). */
  async handle(op: string, args: {job?: {requestId: string; action?: ServerJobAction}; historyId?: string}): Promise<unknown> {
    if (op === 'serverJobAct') {
      if (!args.job || typeof args.job.requestId !== 'string' || !['pause', 'resume', 'cancel', 'retry', 'here'].includes(args.job.action as string)) throw new Error('Invalid request.')
      await this.act(args.job.requestId, args.job.action!)
      return {rows: this.rows()}
    }
    if (op === 'serverJobPicture') return (typeof args.job?.requestId === 'string' ? await this.picture(args.job.requestId) : undefined) ?? null
    if (op === 'serverHistory') return {records: await this.historyList()}
    if (op === 'serverHistoryRemove') {
      if (typeof args.historyId !== 'string' || !args.historyId) throw new Error('Invalid request.')
      await this.historyRemove(args.historyId)
      return {records: this.history.list()}
    }
    throw new Error('Unknown operation.')
  }

  /** The person's download history (every device and the server), newest first. */
  async historyList(): Promise<HistoryRow[]> {
    await this.history.sync()
    return this.history.list()
  }

  /** The finished downloads of this PC are sent to the server's history (each once). */
  historyNote(jobs: LocalDownload[]): Promise<void> {
    return this.history.note(jobs)
  }

  /** Removes a record everywhere; a finished server download this PC asked for leaves its list with it. */
  async historyRemove(id: string): Promise<void> {
    await this.history.remove(id)
    await this.out.dismiss(id)
  }

  owns(requestId: string): boolean {
    return !!this.out.get(requestId)
  }

  async dismiss(requestId: string): Promise<void> {
    await this.out.dismiss(requestId)
    this.deps.changed()
  }

  /** Written to disk first, then sent. */
  async send(inputs: ServerDownload | ServerDownload[]): Promise<void> {
    const sent: string[] = []
    for (const input of Array.isArray(inputs) ? inputs : [inputs]) sent.push((await this.out.create({deviceId: SERVER_JOBS_DEVICE, deviceName: this.deps.serverName, ...input})).requestId)
    this.deps.log?.('info', sent.length === 1 ? 'a download was sent to the server' : `${sent.length} downloads were sent to the server`)
    this.deps.changed()
    this.arm()
    for (const id of sent) void this.deliver(id)
  }

  /** The server is reachable (again): what was not answered yet is sent or asked about. */
  async resume(): Promise<void> {
    for (const job of this.out.list().filter((j) => j.cancelPending)) await this.dropOnServer(job.requestId)
    for (const job of this.open()) await this.deliver(job.requestId)
    this.arm()
    void this.history.sync()
  }

  close(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  private open(): OutgoingJob[] {
    return this.out.openFor(SERVER_JOBS_DEVICE)
  }

  private arm(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.poll(), this.deps.pollMs ?? 2000)
    this.timer.unref?.()
  }

  /** What the server says about the open requests; the timer stops when none are left. */
  private async poll(): Promise<void> {
    if (this.busy) return
    const open = this.open()
    const owed = this.out.list().filter((j) => j.cancelPending)
    if (!open.length && !owed.length) return this.close()
    if (!this.deps.reachable()) return
    this.busy = true
    try {
      for (const job of owed) await this.dropOnServer(job.requestId)
      const ids = open.filter((j) => j.state !== 'sending').map((j) => j.requestId)
      if (ids.length) {
        const answer = await this.deps.client.json<{requests: Record<string, Answer | null>}>('GET', `/v1/jobs?ids=${ids.join(',')}`, {timeoutMs: 10_000})
        for (const id of ids) await this.apply(id, answer.requests?.[id] ?? undefined)
      }
      for (const job of open.filter((j) => j.state === 'sending')) await this.deliver(job.requestId)
    } catch {
      // the server did not answer: asked again on the next tick
    } finally {
      this.busy = false
    }
  }

  private async apply(requestId: string, answer: Answer | undefined): Promise<void> {
    if (answer?.view) await this.applyView(requestId, answer.view)
    else if (answer?.refused) await this.out.update(requestId, {state: 'refused', error: answer.refused.message})
    else if (!answer) await this.deliver(requestId) // the server has no record of it: send it
    this.deps.changed()
  }

  private async applyView(requestId: string, view: RemoteJobView): Promise<void> {
    await this.out.applyView(requestId, view)
    // removed from the history while it ran again: it leaves the list when it ends (the server keeps it removed)
    if (isTerminalJob(view.state) && this.history.sentHere(requestId)) await this.out.dismiss(requestId)
    else if (isTerminalJob(view.state)) void this.history.sync() // the server wrote its record a moment ago
    if (view.itemId) await this.deps.noteItem?.(view.itemId).catch(() => undefined)
  }

  private async deliver(requestId: string): Promise<void> {
    const job = this.out.get(requestId)
    if (!job || isTerminalJob(job.state) || this.inflight.has(requestId)) return
    this.inflight.add(requestId)
    try {
      if (this.unsure.has(requestId)) {
        // a timed-out request may have arrived: ask before anything is sent again
        const known = await this.deps.client.json<Answer>('GET', `/v1/jobs/by-request/${requestId}`, {timeoutMs: 10_000}).catch((error) => {
          if (error instanceof PeerHttpError && error.status === 404) return undefined
          throw error
        })
        if (known) {
          this.unsure.delete(requestId)
          return await this.apply(requestId, known)
        }
      }
      const answer = await this.deps.client.json<{view?: RemoteJobView}>('POST', '/v1/jobs', {
        json: {requestId, url: job.url, format: job.format, ...(job.options !== undefined ? {options: job.options} : {}), ...(job.space ? {space: job.space} : {}), ...(job.musicVideo ? {musicVideo: true} : {}), ...(job.joinPlaylist ? {joinPlaylist: job.joinPlaylist} : {})},
        timeoutMs: 60_000,
      })
      this.unsure.delete(requestId)
      if (answer.view) await this.applyView(requestId, answer.view)
      else await this.out.update(requestId, {state: 'queued'})
    } catch (error) {
      if (error instanceof PeerHttpError) {
        this.unsure.delete(requestId)
        if (error.status === 403) await this.out.update(requestId, {state: 'refused', error: error.message})
        else if (error.status === 507 || error.status === 429) await this.out.update(requestId, {error: error.message}) // stays: tried again
        else if (error.status >= 400 && error.status < 500) await this.out.update(requestId, {state: 'refused', error: error.message})
        if (error.status >= 400) this.deps.log?.('warn', `the server did not take a download: ${error.message}`)
      } else this.unsure.add(requestId) // a lost connection: the same request is sent again, after asking
    } finally {
      this.inflight.delete(requestId)
    }
    this.deps.changed()
  }
}
