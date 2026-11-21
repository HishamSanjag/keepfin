// The Windows app's server mode: the saved sign-in, the link that keeps this computer's copy of the person's library in step with the
// server, the files that go with it, and the way in (a computer with no library just takes the server's; one with a library goes through
// the Combine review with the server as the other device). Free of Electron; keepfinBoot gives it the live pieces.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {RemoteJobRow} from '../../shared/devices.js'
import type {CombineArgs, CombineState} from '../../shared/combine.js'
import {idleServerState, type ServerConnectArgs, type ServerConnectResult, type ServerModeState} from '../../shared/serverMode.js'
import type {SecretBox} from '../cloud/accounts.js'
import type {MergeNet} from '../merge/types.js'
import {netLibraryFor, type StoreLike} from '../net/storeLibrary.js'
import {ServerAccount, type ServerConnection} from './serverAccount.js'
import {normalizeServerUrl, transportProblem} from './serverClient.js'
import type {ServerClient} from './serverClient.js'
import {pickAddress} from './serverAddresses.js'
import {ServerFiles, type ServerFilesDeps} from './serverFiles.js'
import {ServerShared} from './serverShared.js'
import {KeepStore} from './serverKeep.js'
import {ServerJobs, type ServerDownload} from './serverJobs.js'
import {ServerLink, type ServerLinkDeps, type ServerStatus} from './serverLink.js'
import {SERVER_DEVICE_ID, serverMergeNet} from './serverMergeNet.js'

export type ServerStore = StoreLike & ServerFilesDeps['store']

/** The library this computer has open. */
export interface ActiveServerLibrary {
  libraryId: string
  name: string
  root: string
  records?: string
  store: ServerStore
}

export interface ServerModeDeps {
  /** %APPDATA%\Keepfin: server.json lives here. */
  deviceDir: string
  box: SecretBox
  deviceName: string
  platform?: string
  library(): Promise<ActiveServerLibrary | undefined>
  /** The combine* operations of the app (the server is the device 'server'). */
  combine(op: string, args: CombineArgs): Promise<CombineState>
  /** The name under which this computer already holds [libraryId] as another library, if it does. */
  holds(libraryId: string): string | undefined
  push(event: {type: 'server'; state: ServerModeState}): void
  /** Files came down: the library looks again for what is in its folders. */
  filesArrived?(): void
  /** The rows of downloads sent to the server changed. */
  jobsChanged?(): void
  /** Tests poll quickly. */
  jobsPollMs?: number
  log?(level: 'info' | 'warn' | 'error', line: string): void
  /** Free bytes on the disk that holds [root] (tests set it). */
  freeBytes?(root: string): Promise<number>
  /** How often the network is looked at for a change (10 s). */
  networkWatchMs?: number
  /** Tests make the address check quick. */
  addresses?: {timeoutMs?: number; staggerMs?: number}
  /** Tests make the link quick. */
  link?: Pick<ServerLinkDeps, 'helloTimeoutMs' | 'heartbeatMs' | 'backoffMinMs' | 'backoffMaxMs'>
}

const fail = (message: string): never => {
  throw new Error(message)
}

export class ServerMode {
  private readonly account: ServerAccount
  private conn: ServerConnection | undefined
  private client: ServerClient | undefined
  private link: ServerLink | undefined
  private files: ServerFiles | undefined
  private reachable = false
  private jobs: ServerJobs | undefined
  private netTimer: NodeJS.Timeout | undefined
  private keep: KeepStore | undefined
  private shared: ServerShared | undefined

  constructor(private readonly deps: ServerModeDeps) {
    this.account = new ServerAccount({dir: deps.deviceDir, box: deps.box, platform: deps.platform})
  }

  /** On app start: resumes a saved sign-in when the open library is the server's. */
  async start(): Promise<void> {
    this.conn = await this.account.connection()
    this.client = await this.account.client()
    if (this.conn && !this.client) this.deps.log?.('warn', 'the saved server sign-in could not be read')
    await this.linkUp()
    await this.jobsUp()
    this.emit()
  }

  state(): ServerModeState {
    const conn = this.conn
    if (!conn) return idleServerState
    const status = this.link?.current() ?? {state: 'idle' as const}
    return {
      connection: {url: this.client?.url ?? conn.url, personName: conn.personName, libraryId: conn.libraryId, addresses: conn.addresses},
      keep: this.keepState(),
      status: {state: status.state, lastSyncAt: 'lastSyncAt' in status ? status.lastSyncAt : undefined, pending: 'pending' in status ? status.pending : undefined, note: 'note' in status ? status.note : undefined},
      notOnServer: (this.files?.notOnServer() ?? []).map(({item, message}) => ({item, message})),
      ...(this.shared?.current() ? {shared: this.shared.current()} : {}),
      ...(this.link ? {} : {needsCombine: true}),
    }
  }

  handle(op: string, args: ServerConnectArgs, combine?: CombineArgs): Promise<unknown> | unknown {
    const keep = combine?.keep === 'mine' ? 'mine' : 'theirs'
    switch (op) {
      case 'serverConnect':
        return this.connect(args)
      case 'serverState':
        return this.state()
      case 'serverSyncNow':
        this.link?.syncNow()
        return this.state()
      case 'serverDisconnect':
        return this.disconnect()
      case 'serverKeepSet':
        return this.keepSet(args)
      case 'serverAlwaysSet':
        return this.alwaysSet(args)
      case 'serverAddressAdd':
        return this.addressAdd(args.address)
      case 'serverSharedState':
      case 'serverSharedItems':
      case 'serverSharedKeep':
      case 'serverSharedFavorite':
      case 'serverSharedAddToPlaylist':
        return this.sharedOp(op, args.shared ?? {})
      case 'serverAddressRemove':
        return this.addressRemove(args.address)
      case 'serverCombinePreview':
        return this.combineOp('combinePreview', keep, true)
      case 'serverCombineStart':
        return this.combineOp('combineStart', keep, true)
      case 'serverCombineCancel':
        return this.combineOp('combineCancel', keep, false)
      default:
        throw new Error('Unknown request.')
    }
  }

  async connect(args: ServerConnectArgs): Promise<ServerConnectResult> {
    if (this.conn) fail('This computer is already connected to a server. Disconnect it first.')
    const {url, person, password} = args
    if (typeof url !== 'string' || typeof person !== 'string' || typeof password !== 'string' || !url || !person || !password) fail('Enter the server address, your name and your password.')
    const name = typeof args.deviceName === 'string' && args.deviceName.trim() ? args.deviceName.trim().slice(0, 40) : this.deps.deviceName
    const conn = await this.account.connect(url!, name, person!, password!)
    this.conn = conn
    this.client = await this.account.client()
    this.reachable = true
    await this.jobsUp()
    this.deps.log?.('info', `signed in to the server at ${new URL(conn.url).host} as this computer`)
    const library = await this.deps.library()
    if (!library) {
      await this.disconnect()
      return fail('Open your Keepfin folder first, then connect to the server.')
    }
    if (library.libraryId === conn.libraryId) {
      await this.linkUp()
      return {state: this.emit()}
    }
    const held = this.deps.holds(conn.libraryId)
    if (held) {
      await this.disconnect()
      return fail(`This computer already has that library as "${held}". Open it from Settings, Devices, then connect.`)
    }
    if (await isEmpty(library.store)) {
      // nothing here to lose or to merge: the server's library becomes this computer's (the app restarts into it)
      this.deps.log?.('info', 'this computer has no library items: taking the server library as its own')
      await this.deps.combine('combineStart', {deviceId: SERVER_DEVICE_ID, keep: 'theirs'})
      return {state: this.emit(), joining: true}
    }
    return {state: this.emit(), needsCombine: true}
  }

  /** Stops the link and forgets the sign-in; the library and its files stay as this computer's own. */
  async disconnect(): Promise<ServerModeState> {
    await this.link?.stop()
    this.link = undefined
    this.files = undefined
    this.keep = undefined
    await this.shared?.clear()
    this.shared = undefined
    this.stopWatching()
    this.jobs?.close()
    this.jobs = undefined
    await fs.rm(this.jobsFile(), {force: true}).catch(() => undefined)
    this.deps.jobsChanged?.()
    this.client?.close()
    this.client = undefined
    this.conn = undefined
    this.reachable = false
    await this.account.disconnect()
    this.deps.log?.('info', 'disconnected from the server; the library stays on this computer')
    return this.emit()
  }

  /** The server as the other device of a Combine, while signed in. */
  mergeNet(): MergeNet | undefined {
    const {conn, client} = this
    if (!conn || !client) return undefined
    return serverMergeNet({client, libraryId: conn.libraryId, serverName: 'Your Keepfin Server', holds: this.deps.holds, online: () => this.reachable, syncNow: () => this.link?.syncNow()})
  }

  /** A merge is writing: the link rests until it is done. */
  hold(on: boolean): void {
    if (on) void this.link?.stop()
    else this.link?.start()
  }

  async close(): Promise<void> {
    this.stopWatching()
    this.jobs?.close()
    await this.link?.stop()
    this.client?.close()
  }

  private async combineOp(op: 'combinePreview' | 'combineStart' | 'combineCancel', keep: 'mine' | 'theirs', probe: boolean): Promise<CombineState> {
    if (!this.conn) fail('Connect to a server first.')
    if (probe) await this.probe()
    return this.deps.combine(op, {deviceId: SERVER_DEVICE_ID, keep})
  }

  /** Asks the server to say hello, so the Combine knows whether it is reachable now. */
  private async probe(): Promise<void> {
    try {
      const hello = await this.client!.json<{serverId?: string}>('GET', '/api/v1/sync/hello', {timeoutMs: 5000})
      this.reachable = !this.conn?.serverId || hello.serverId === this.conn.serverId
    } catch {
      this.reachable = false
    }
    if (!this.reachable) fail('The server cannot be reached right now. Check that it is on and try again.')
  }

  /** Starts the link when the open library is the server's. */
  private async linkUp(): Promise<void> {
    const {conn, client} = this
    if (!conn || !client || this.link) return
    const library = await this.deps.library()
    if (!library || library.libraryId !== conn.libraryId) return
    const net = netLibraryFor(library.store, {libraryId: library.libraryId, name: library.name, root: library.root, records: library.records})
    this.keep = new KeepStore(this.deps.deviceDir, library.libraryId)
    const files = new ServerFiles({client, lib: {root: library.root, libraryId: library.libraryId}, store: library.store, keep: this.keep, log: (line) => this.deps.log?.('info', line), freeBytes: () => (this.deps.freeBytes ?? freeBytesOf)(library.root)})
    this.files = files
    const shared = (this.shared = new ServerShared({dir: path.join(this.deps.deviceDir, 'server-shared'), client, libraryId: library.libraryId, reachable: () => this.reachable, changed: () => void shared.state().then(() => this.emit()), log: (level, line) => this.deps.log?.(level, line)}))
    void shared.state().then(() => this.emit())
    this.link = new ServerLink({
      client,
      library: () => net,
      serverId: conn.serverId,
      resolveAddress: (signal) => this.resolveAddress(signal),
      afterPass: async (signal) => {
        const report = await files.run(signal)
        if (report.downloaded > 0) this.deps.filesArrived?.()
        await shared.refresh(signal)
        return {pending: report.pending}
      },
      onShared: (version) => void shared.noticed(version),
      onStatus: (status) => this.onStatus(status),
      log: (line) => this.deps.log?.('info', line),
      ...this.deps.link,
    })
    this.link.start()
    this.watchNetwork()
  }

  /** The address that answers now (the one used last is asked first); true when it changed. */
  private async resolveAddress(signal: AbortSignal): Promise<boolean> {
    const {conn, client} = this
    if (!conn || !client) throw new Error('Not connected.')
    const url = await pickAddress(client, conn.addresses, {last: client.url, serverId: conn.serverId, signal, ...this.deps.addresses})
    if (url === client.url) return false
    client.use(url)
    await this.account.setUrl(url)
    this.conn = {...conn, url}
    this.deps.log?.('info', `the server answers at ${new URL(url).host} now`)
    return true
  }

  /** A change of network (Wi-Fi switched, Tailscale came up) makes the link look at every address again at once. */
  private watchNetwork(): void {
    const signature = () => JSON.stringify(Object.entries(os.networkInterfaces()).map(([name, list]) => [name, (list ?? []).filter((a) => !a.internal).map((a) => a.address).sort()]).sort())
    let last = signature()
    this.netTimer = setInterval(() => {
      const now = signature()
      if (now === last) return
      last = now
      this.link?.syncNow()
    }, this.deps.networkWatchMs ?? 10_000)
    this.netTimer.unref?.()
  }

  private stopWatching(): void {
    clearInterval(this.netTimer)
    this.netTimer = undefined
  }

  /** What this PC keeps: the library's files by the keep rules, and the kept shared spaces counted as always kept. */
  private keepState(): ServerModeState['keep'] {
    const keep = this.files?.keepState()
    return keep && this.shared ? {...keep, alwaysBytes: keep.alwaysBytes + this.shared.keptBytes()} : keep
  }

  /** The source behind `keepfin-media://shared/<id>` (a file of a shared space), or undefined. */
  sharedSource(id: string) {
    return this.shared?.source(id)
  }

  sharedArt(id: string) {
    return this.shared?.art(id)
  }

  private async sharedOp(op: string, a: NonNullable<ServerConnectArgs['shared']>): Promise<unknown> {
    const shared = this.shared
    if (!shared) return op === 'serverSharedState' ? {spaces: [], online: false} : fail('Connect to a server first.')
    const text = (value: unknown) => (typeof value === 'string' && value ? value : fail('Choose a space or an item first.'))
    switch (op) {
      case 'serverSharedState':
        return shared.state()
      case 'serverSharedItems':
        return shared.items(text(a.spaceId), typeof a.after === 'string' ? a.after : undefined, typeof a.limit === 'number' ? a.limit : 500)
      case 'serverSharedKeep':
        return shared.keep(text(a.spaceId), a.on === true)
      case 'serverSharedFavorite':
        return shared.favorite(text(a.itemId), a.on === true)
      default:
        return shared.addToPlaylist(text(a.itemId), text(a.playlistId))
    }
  }
  private async keepSet(args: ServerConnectArgs): Promise<ServerModeState> {
    const choice = args.keep
    if (!this.keep || (choice?.mode !== 'everything' && choice?.mode !== 'auto')) return fail('Connect to a server first.')
    const cap = typeof choice.capBytes === 'number' && Number.isFinite(choice.capBytes) && choice.capBytes > 0 ? Math.trunc(choice.capBytes) : undefined
    await this.keep.setChoice({mode: choice.mode, ...(choice.mode === 'auto' && cap ? {capBytes: cap} : {})})
    this.deps.log?.('info', `this PC keeps ${choice.mode === 'auto' ? 'the files it uses most' : 'every file'}`)
    this.link?.syncNow()
    return this.state()
  }

  private async alwaysSet(args: ServerConnectArgs): Promise<ServerModeState> {
    const a = args.always
    if (!this.keep || !a || typeof a.id !== 'string' || !a.id || !['space', 'playlist', 'item'].includes(a.kind)) return fail('Connect to a server first.')
    await this.keep.setAlways(a.kind, a.id, a.on === true)
    this.deps.log?.('info', `${a.kind} ${a.on === true ? 'is' : 'is no longer'} always kept on this PC`)
    this.link?.syncNow()
    return this.state()
  }

  /** Adds another address of the server (home network, Tailscale address or name) once the server answers there as itself. */
  private async addressAdd(address: string | undefined): Promise<ServerModeState> {
    const {conn, client} = this
    if (!conn || !client) return fail('Connect to a server first.')
    const url = normalizeServerUrl(typeof address === 'string' ? address : '')
    if (!url) return fail('That is not an address of a server. Use something like http://my-server:8080.')
    const refused = transportProblem(url)
    if (refused) return fail(refused)
    if (conn.addresses.includes(url)) return fail('That address is already in the list.')
    const id = await client.probe(url, 5000)
    if (id === undefined) return fail('Nothing answered at that address, so it was not added. Check it, and that Tailscale is on if it is a Tailscale address.')
    if (conn.serverId && id !== conn.serverId) return fail('That address is a different server, so it was not added.')
    await this.account.addAddress(url)
    this.conn = await this.account.connection()
    this.deps.log?.('info', `server address added: ${new URL(url).host}`)
    return this.emit()
  }

  private async addressRemove(address: string | undefined): Promise<ServerModeState> {
    if (!this.conn || typeof address !== 'string') return fail('Connect to a server first.')
    await this.account.removeAddress(address)
    this.conn = await this.account.connection()
    // the one in use went: the next pass picks another
    if (this.client?.url === address) this.link?.syncNow()
    return this.emit()
  }

  private onStatus(status: ServerStatus): void {
    const was = this.reachable
    this.reachable = status.state === 'connected' || status.state === 'syncing'
    if (this.reachable && !was) void this.jobs?.resume().catch(() => undefined)
    if (status.state === 'removed' || status.state === 'signedOut') this.deps.log?.('warn', `the server sign-in ended (${status.state}); the library stays on this computer`)
    this.emit()
  }

  /** Rows for the downloads this computer sent to the server. */
  jobRows(): RemoteJobRow[] {
    return this.jobs?.rows() ?? []
  }

  ownsJob(requestId: string): boolean {
    return !!this.jobs?.owns(requestId)
  }

  dismissJob(requestId: string): Promise<void> {
    return this.jobs?.dismiss(requestId) ?? Promise.resolve()
  }

  /** Sends downloads to the server (each with a request id of its own) when it is reachable and the person did not ask for this computer to download; false: download here. */
  async enqueueOnServer(inputs: ServerDownload | ServerDownload[], downloadHere: boolean): Promise<boolean> {
    if (!this.jobs?.usable(downloadHere)) return false
    await this.jobs.send(Array.isArray(inputs) ? inputs : [inputs])
    return true
  }

  private jobsFile(): string {
    return path.join(this.deps.deviceDir, 'server-jobs.json')
  }

  private async jobsUp(): Promise<void> {
    if (this.jobs || !this.conn || !this.client) return
    this.jobs = await ServerJobs.open({file: this.jobsFile(), client: this.client, reachable: () => this.reachable, serverName: 'Your Keepfin Server', noteItem: (id) => this.keep?.noteDownloadedHere([id]) ?? Promise.resolve(), changed: () => this.deps.jobsChanged?.(), log: this.deps.log, pollMs: this.deps.jobsPollMs})
  }

  private emit(): ServerModeState {
    const state = this.state()
    this.deps.push({type: 'server', state})
    return state
  }
}

async function freeBytesOf(root: string): Promise<number> {
  const stat = await fs.statfs(root)
  return Number(stat.bavail) * Number(stat.bsize)
}

/** A library with no items at all (a fresh one): joining the server's loses nothing and needs no review. */
async function isEmpty(store: ServerStore): Promise<boolean> {
  return (await store.views()).items.length === 0
}
