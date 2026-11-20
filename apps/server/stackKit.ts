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
  close(): Promise<void>
}

const OWNER = {name: 'Owner', password: 'correct horse battery'}
const BOB = {name: 'Bob', password: 'bobs long password'}

export async function startStack(options: {limitOf?: (personId: string) => number | undefined} = {}): Promise<Stack> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-stack-'))
  const config = path.join(root, 'config')
  const dataDir = path.join(config, 'server')
  fs.mkdirSync(dataDir, {recursive: true})
  const media = path.join(root, 'media')
  await ensureMediaFolder({config, media})
  const accounts = new Accounts({dir: dataDir})
  const ownerId = (await accounts.createOwner(OWNER.name, OWNER.password)).id
  const bobId = (await accounts.add(ownerId, BOB)).id
  const people = new People({dir: path.join(config, 'people')})
  const host = await startHost(serverPlatform({config, media, version: '1.0.0'}), () => undefined, {
    primaryPersonId: () => ownerId,
    people,
    knownPerson: (id) => !!accounts.get(id),
    personName: (id) => accounts.get(id)?.name,
    limitOf: options.limitOf,
    libraries: {registryFile: path.join(dataDir, 'libraries.json')},
  })
  await host.welcome(ownerId)
  await host.welcome(bobId)
  const devices = new Devices({dir: dataDir})
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html></html>')
  const app = createServer({host, accounts, sessions: new Sessions({dir: dataDir}), devices, sync: host.sync, jobs: host.jobs, checkJobUrl: async (url) => url, webRoot: web, dataDir, version: '1.0.0', logger: quietLogger})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  return {
    root,
    media,
    url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`,
    host,
    accounts,
    devices,
    owner: {id: ownerId, ...OWNER},
    bob: {id: bobId, ...BOB},
    async close() {
      await app.close()
      await host.close()
      people.closeAll()
      fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
    },
  }
}

/** A device's own copy of a library: a Keepfin folder and an open store, as the app has them. */
export async function openDeviceStore(root: string, libraryId: string, state: string, now: () => number = Date.now): Promise<KeepfinStore> {
  await createKeepfinFolder(root, {libraryId, replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  return KeepfinStore.open({root, libraryId, actor: randomUUID(), deviceDir: path.join(state, 'dev'), outboxDir: path.join(state, 'outbox'), newId: randomUUID, now, flushIdleMs: 20, watch: false})
}
export const dbg = async (s: Stack) => { const sess = (s.host as any).sync.source; const lib = await sess.libraryFor(s.bob.id); return {id: lib?.libraryId} }
