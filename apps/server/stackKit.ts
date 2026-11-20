// A real server stack in one process for the tests of apps syncing with it: the host with a library per person, the accounts, the
// devices and the HTTP server, all on temp folders. Used by the device-library and the Windows server-mode tests.
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import type {AddressInfo} from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {startHost, type Host} from '../../packages/engine/host.js'
import {createKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {KeepfinStore} from '../../packages/engine/store/store.js'
import {Accounts} from './accounts.js'
import {Devices} from './devices.js'
import {createServer} from './http.js'
import {quietLogger} from './log.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Sessions} from './sessions.js'

export type Stack = {
  root: string
  media: string
  url: string
  host: Host
  accounts: Accounts
  devices: Devices
  owner: {id: string; name: string; password: string}
  bob: {id: string; name: string; password: string}
  /** The server process goes away (the HTTP server and the host close); every folder stays. */
  stop(): Promise<void>
  /** Starts the server again on the same folders and the same port. */
  start(): Promise<void>
  /** A copy of the server's config and media folders as they are now (the server is stopped while it is taken). */
  backup(): Promise<string>
  /** Replaces the server's folders (or only [parts]) with a backup and starts it (the server is stopped for the swap). */
  restore(backup: string, parts?: ('config' | 'media')[]): Promise<void>
  close(): Promise<void>
}

const OWNER = {name: 'Owner', password: 'correct horse battery'}
const BOB = {name: 'Bob', password: 'bobs long password'}
type Running = {host: Host; people: People; accounts: Accounts; devices: Devices; app: ReturnType<typeof createServer>}

async function bring(root: string, options: {limitOf?: (personId: string) => number | undefined}, port: number, ids: {ownerId: string; bobId: string}, first: boolean): Promise<Running> {
  const config = path.join(root, 'config')
  const dataDir = path.join(config, 'server')
  const media = path.join(root, 'media')
  const accounts = new Accounts({dir: dataDir})
  const people = new People({dir: path.join(config, 'people')})
  const host = await startHost(serverPlatform({config, media, version: '1.0.0'}), () => undefined, {
    primaryPersonId: () => ids.ownerId,
    people,
    knownPerson: (id) => !!accounts.get(id),
    personName: (id) => accounts.get(id)?.name,
    limitOf: options.limitOf,
    libraries: {registryFile: path.join(dataDir, 'libraries.json')},
  })
  if (first) {
    await host.welcome(ids.ownerId)
    await host.welcome(ids.bobId)
  }
  const devices = new Devices({dir: dataDir, mirror: path.join(media, '.keepfin', 'revoked-devices.json')})
  const web = path.join(root, 'web')
  const app = createServer({host, accounts, sessions: new Sessions({dir: dataDir}), devices, sync: host.sync, jobs: host.jobs, checkJobUrl: async (url) => url, webRoot: web, dataDir, version: '1.0.0', logger: quietLogger})
  await new Promise<void>((resolve) => app.server.listen(port, '127.0.0.1', resolve))
  return {host, people, accounts, devices, app}
}

export async function startStack(options: {limitOf?: (personId: string) => number | undefined} = {}): Promise<Stack> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-stack-'))
  const config = path.join(root, 'config')
  const dataDir = path.join(config, 'server')
  fs.mkdirSync(dataDir, {recursive: true})
  const media = path.join(root, 'media')
  await ensureMediaFolder({config, media})
  const seed = new Accounts({dir: dataDir})
  const ownerId = (await seed.createOwner(OWNER.name, OWNER.password)).id
  const bobId = (await seed.add(ownerId, BOB)).id
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html></html>')
  const ids = {ownerId, bobId}
  let running: Running | undefined = await bring(root, options, 0, ids, true)
  const port = (running.app.server.address() as AddressInfo).port
  let backups = 0
  const stack: Stack = {
    root,
    media,
    url: `http://127.0.0.1:${port}`,
    host: running.host,
    accounts: running.accounts,
    devices: running.devices,
    owner: {id: ownerId, ...OWNER},
    bob: {id: bobId, ...BOB},
    async stop() {
      const current = running
      running = undefined
      if (!current) return
      await current.app.close()
      await current.host.close()
      current.people.closeAll()
    },
    async start() {
      if (running) return
      running = await bring(root, options, port, ids, false)
      Object.assign(stack, {host: running.host, accounts: running.accounts, devices: running.devices})
    },
    async backup() {
      await stack.stop()
      const into = path.join(root, `backup-${++backups}`)
      fs.cpSync(config, path.join(into, 'config'), {recursive: true})
      fs.cpSync(media, path.join(into, 'media'), {recursive: true})
      await stack.start()
      return into
    },
    async restore(backup, parts = ['config', 'media']) {
      await stack.stop()
      for (const name of parts) {
        fs.rmSync(path.join(root, name), {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
        fs.cpSync(path.join(backup, name), path.join(root, name), {recursive: true})
      }
      await stack.start()
    },
    async close() {
      await stack.stop()
      fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
    },
  }
  return stack
}
/** A device's own copy of a library: a Keepfin folder and an open store, as the app has them. */
export async function openDeviceStore(root: string, libraryId: string, state: string, now: () => number = Date.now): Promise<KeepfinStore> {
  // a computer that restarts opens the folder it already has
  if (!fs.existsSync(path.join(root, '.keepfin'))) await createKeepfinFolder(root, {libraryId, replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  return KeepfinStore.open({root, libraryId, actor: randomUUID(), deviceDir: path.join(state, 'dev'), outboxDir: path.join(state, 'outbox'), newId: randomUUID, now, flushIdleMs: 20, watch: false})
}
export const dbg = async (s: Stack) => { const sess = (s.host as any).sync.source; const lib = await sess.libraryFor(s.bob.id); return {id: lib?.libraryId} }
