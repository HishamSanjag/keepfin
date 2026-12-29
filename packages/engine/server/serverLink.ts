// The connection loop to a Keepfin Server: say hello (5 seconds), sync the person's library, then wait for a change notice, a change of
// our own library or the next minute. An unreachable server is retried with back-off (2 s up to 30 s). A removed device stops for good
// and deletes nothing.
import type WebSocket from 'ws'
import {backoffDelay} from '../net/link.js'

/** A server that comes back is found within this long: a hello to a home server is cheap, so the app never waits for Sync now. */
export const SERVER_RETRY_MAX_MS = 30_000
import {syncLibrary} from '../net/sync.js'
import type {NetLibrary} from '../net/types.js'
import {DeviceRemoved, NotSignedIn, type ServerClient} from './serverClient.js'

export type ServerState = 'connected' | 'offline' | 'syncing' | 'removed' | 'signedOut'

export interface ServerStatus {
  state: ServerState
  lastSyncAt?: number
  /** Files still to come or go (from the files step). */
  pending?: number
  /** Plain words about the last problem, when there is one. */
  note?: string
}

export interface ServerLinkDeps {
  client: Pick<ServerClient, 'json' | 'events' | 'asPeer'>
  library: () => NetLibrary
  /** The server this device enrolled with: a hello from another one is not trusted. */
  serverId?: string
  /** Replaces the hello: picks the address that answers (and checks the server's id); true when the address changed. Throws when none answers. */
  resolveAddress?: (signal: AbortSignal) => Promise<boolean>
  /** After the segments are exchanged: the files (serverFiles.ts). Its failure is a note, not an offline server. */
  afterPass?: (signal: AbortSignal) => Promise<{pending?: number} | void>
  /** The server says what this person may see of shared spaces changed (version). */
  onShared?: (version: string) => void
  onStatus?: (status: ServerStatus) => void
  log?: (message: string) => void
  now?: () => number
  helloTimeoutMs?: number
  heartbeatMs?: number
  backoffMinMs?: number
  backoffMaxMs?: number
}

export class ServerLink {
  private status: ServerStatus = {state: 'offline'}
  private stopped = true
  private controller = new AbortController()
  private wake: (() => void) | undefined
  private kicked = false
  private socket: WebSocket | undefined
  private offChange: (() => void) | undefined
  private failures = 0
  private loop: Promise<void> | undefined

  constructor(private readonly deps: ServerLinkDeps) {}

  current(): ServerStatus {
    return this.status
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.controller = new AbortController()
    this.offChange = this.deps.library().onChange(() => this.syncNow())
    this.loop = this.run()
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.controller.abort()
    this.offChange?.()
    this.offChange = undefined
    this.closeSocket()
    this.wake?.()
    await this.loop?.catch(() => undefined)
  }

  /** Makes the next pass happen now (also ends a back-off wait). */
  syncNow(): void {
    this.kicked = true
    this.wake?.()
  }

  private set(next: Partial<ServerStatus> & {state: ServerState}): void {
    this.status = {...this.status, note: undefined, ...next}
    this.deps.onStatus?.(this.status)
  }

  private async run(): Promise<void> {
    const {signal} = this.controller
    while (!this.stopped) {
      try {
        await this.hello(signal)
        this.failures = 0
        this.openSocket()
        this.set({state: 'syncing'})
        const note = await this.pass(signal)
        this.set({state: 'connected', lastSyncAt: (this.deps.now ?? Date.now)(), note})
        await this.wait(this.deps.heartbeatMs ?? 60_000)
      } catch (error) {
        if (this.stopped) return
        if (error instanceof DeviceRemoved) return this.end('removed', 'The server removed this device.')
        if (error instanceof NotSignedIn) return this.end('signedOut', 'This device is not signed in to the server any more.')
        this.failures++
        this.closeSocket()
        this.set({state: 'offline', note: error instanceof Error ? error.message : 'The server could not be reached.'})
        this.deps.log?.(`server offline (${this.failures} in a row)`)
        await this.wait(backoffDelay(this.failures - 1, this.deps.backoffMinMs ?? 2000, this.deps.backoffMaxMs ?? SERVER_RETRY_MAX_MS))
      }
    }
  }

  private end(state: 'removed' | 'signedOut', note: string): void {
    this.stopped = true
    this.offChange?.()
    this.offChange = undefined
    this.closeSocket()
    this.set({state, note})
  }

  private async hello(signal: AbortSignal): Promise<void> {
    if (this.deps.resolveAddress) {
      // several addresses: the one that answers is picked, and the change socket moves with it
      if (await this.deps.resolveAddress(signal)) this.closeSocket()
      return
    }
    const answer = await this.deps.client.json<{serverId?: string}>('GET', '/api/v1/sync/hello', {timeoutMs: this.deps.helloTimeoutMs ?? 5000, signal})
    if (this.deps.serverId && answer.serverId !== this.deps.serverId) throw new Error('This address is a different server from the one this device joined.')
  }

  /** One pass: segments both ways, then the files; repeated at once while changes came in meanwhile. */
  private async pass(signal: AbortSignal): Promise<string | undefined> {
    this.kicked = false
    const report = await syncLibrary(this.deps.client.asPeer(), this.deps.library(), signal)
    if (report.denied) return 'The server does not let this device sync the library.'
    try {
      const files = await this.deps.afterPass?.(signal)
      if (files && files.pending !== undefined) this.status = {...this.status, pending: files.pending}
    } catch (error) {
      if (error instanceof DeviceRemoved || error instanceof NotSignedIn) throw error
      this.deps.log?.(`files not synced: ${error instanceof Error ? error.message : 'unknown'}`)
      return 'Some files could not be moved yet.'
    }
    return undefined
  }

  private openSocket(): void {
    if (this.socket && this.socket.readyState <= 1) return
    const socket = this.deps.client.events(
      (message) => {
        const note = message as {t?: string; version?: unknown}
        if (note?.t === 'segments') this.syncNow()
        else if (note?.t === 'shared' && typeof note.version === 'string') this.deps.onShared?.(note.version)
      },
      () => {
        if (this.socket === socket) this.socket = undefined
      },
    )
    this.socket = socket
  }

  private closeSocket(): void {
    try {
      this.socket?.close()
    } catch {
      // already closed
    }
    this.socket = undefined
  }

  /** Sleeps until [ms] pass, a kick, or stop. Returns at once when a kick came during the pass. */
  private wait(ms: number): Promise<void> {
    if (this.kicked || this.stopped) {
      this.kicked = false
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer)
        this.wake = undefined
        this.kicked = false
        resolve()
      }
      const timer = setTimeout(done, ms)
      timer.unref?.()
      this.wake = done
    })
  }
}
