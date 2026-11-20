// Downloads this computer asks its Keepfin Server to make (spec 3): the "Download on..." request of the device protocol, sent to the server.
// Each request is written to disk with its request id before it is sent and resent until the server answers; after a timeout the server
// is asked about that id first, so one link is never downloaded twice. The server's view of each job is shown as a row in the downloads.
import type {RemoteJobRow} from '../../shared/devices.js'
import {PeerHttpError} from '../net/client.js'
import {isTerminalJob, OutgoingJobs, type OutgoingJob} from '../net/jobs.js'
import type {RemoteJobView} from '../manager.js'
import type {ServerClient} from './serverClient.js'

export const SERVER_JOBS_DEVICE = 'server'

/** One download for the server: the link, how to save it, and what goes with it. */
export type ServerDownload = {url: string; format: unknown; options?: unknown; space?: string; musicVideo?: boolean; joinPlaylist?: string}

type Answer = {view?: RemoteJobView; refused?: {error: string; message: string}}

export interface ServerJobsDeps {
  file: string
  client: Pick<ServerClient, 'json'>
  /** The server answered hello a moment ago. */
  reachable(): boolean
  serverName: string
  /** A job finished here on the server: its library item is one this computer asked for (the keep rules put those first). */
  noteItem?(itemId: string): Promise<unknown>
  /** A row changed. */
  changed(): void
  log?(level: 'info' | 'warn' | 'error', line: string): void
  pollMs?: number
}

export class ServerJobs {
  private timer: NodeJS.Timeout | undefined
  private readonly unsure = new Set<string>()
  private busy = false
  private readonly inflight = new Set<string>()

  private constructor(
    private readonly deps: ServerJobsDeps,
    private readonly out: OutgoingJobs,
  ) {}

  static async open(deps: ServerJobsDeps): Promise<ServerJobs> {
    const jobs = new ServerJobs(deps, await OutgoingJobs.open(deps.file))
    if (jobs.open().length) jobs.arm()
    return jobs
  }

  /** True when a new download goes to the server: it is reachable and the person did not ask for this computer to download. */
  usable(downloadHere: boolean): boolean {
    return !downloadHere && this.deps.reachable()
  }

  rows(): RemoteJobRow[] {
    return this.out.list().slice(0, 100).map((j) => ({requestId: j.requestId, deviceId: SERVER_JOBS_DEVICE, deviceName: this.deps.serverName, url: j.url, state: j.state, percent: j.percent, title: j.title, label: j.label, speed: j.speed, eta: j.eta, totalBytes: j.totalBytes, error: j.error, createdAt: j.createdAt}))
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
    for (const job of this.open()) await this.deliver(job.requestId)
    this.arm()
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
    if (!open.length) return this.close()
    if (!this.deps.reachable()) return
    this.busy = true
    try {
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
