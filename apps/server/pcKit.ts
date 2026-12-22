// A Windows computer for the server-mode tests: a device folder, a Keepfin folder with its profile, the library store, the real Combine
// engine (with the server as its other device) and a ServerMode over them. `boot()` is what an app start does; `stop()` is quitting.
import {createHash, randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {SeparateEngine} from '../../packages/engine/merge/separate.js'
import {CombineService} from '../../packages/engine/merge/service.js'
import {netPortFor} from '../../packages/engine/merge/netPort.js'
import {localEmptyNet} from '../../packages/engine/merge/localNet.js'
import {splitNet} from '../../packages/engine/merge/splitNet.js'
import {directStore} from '../../packages/engine/merge/stores.js'
import type {MergeStore} from '../../packages/engine/merge/types.js'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {ServerMode, type ActiveServerLibrary} from '../../packages/engine/server/serverMode.js'
import {createKeepfinFolder, openKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {createFirstProfile, ensureProfileDir, loadProfiles, pickColor, profileDir, setProfileLibrary} from '../../packages/engine/store/profiles.js'
import {KeepfinStore} from '../../packages/engine/store/store.js'
import type {ServerModeState} from '../../packages/shared/serverMode.js'
import type {CombineState} from '../../packages/shared/combine.js'

export const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}
const WIRE_MUSIC = '6b8e1c10-2d3a-4f55-8a01-000000000002'
export const uuidN = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export interface Pc {
  deviceDir: string
  root: string
  mode: ServerMode
  store: KeepfinStore
  library: ActiveServerLibrary
  pushes: ServerModeState[]
  combines: CombineState[]
  relaunches: number
  /** An item with a real file, in this computer's library. */
  put(n: number, title: string, space?: string): Promise<void>
  titles(): string[]
  combine(op: string, args?: {keep?: 'mine' | 'theirs'}): Promise<CombineState>
  /** Quits the app: the link stops and the store closes. */
  stop(): Promise<void>
  /** Starts the app again on the same folders (what a restart does) and returns the new state of the computer. */
  boot(): Promise<Pc>
}

export async function newPc(base: string, name: string, clock: {t: number} = {t: 1_700_000_000_000}): Promise<Pc> {
  const deviceDir = path.join(base, name, 'AppData')
  const root = path.join(base, name, 'Keepfin')
  const libraryId = randomUUID()
  await createKeepfinFolder(root, {libraryId, replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  const profileId = randomUUID()
  await ensureProfileDir(deviceDir, profileId)
  await createFirstProfile(deviceDir, {id: profileId, name: 'PC library', color: pickColor(0), folder: root, libraryId, actorId: randomUUID(), now: new Date().toISOString()})
  return bootPc(deviceDir, root, clock, 0)
}

async function readProfile(deviceDir: string) {
  const profiles = (await loadProfiles(deviceDir))!
  const current = profiles.profiles.find((p) => p.id === profiles.current)!
  const opened = await openKeepfinFolder(current.folder)
  if (!opened.ok) throw new Error('folder')
  return {current, folder: opened.folder, dir: profileDir(deviceDir, current.id)}
}

async function bootPc(deviceDir: string, root: string, clock: {t: number}, relaunches: number): Promise<Pc> {
  let {current, folder, dir} = await readProfile(deviceDir)
  let store!: KeepfinStore
  const open = (options: {root: string; records?: string; libraryId: string; actor: string; outboxDir: string; statePath?: string}) =>
    KeepfinStore.open({...options, deviceDir, newId: randomUUID, now: () => (clock.t += 1), flushIdleMs: 20, watch: false})
  const pushes: ServerModeState[] = []
  const combines: CombineState[] = []
  const pc = {relaunches} as {relaunches: number}
  const merged: MergeStore[] = []
  const profile = () => ({profileId: current.id, folder: folder.root, libraryId: current.libraryId, replicaId: folder.replicaId, actorId: current.actorId, profileDir: dir, name: current.name})
  const sessionStore = () => directStore(store, {closeIt: false})
  // the server is the only other device; the network service is not part of these tests
  let mode: ServerMode
  const engine = new SeparateEngine({
    deviceDir,
    newId: randomUUID,
    now: () => clock.t,
    deviceName: 'PC',
    profile,
    sStore: sessionStore,
    activeStore: sessionStore,
    openStore: async (o) => {
      const t = await open({root: o.root, records: o.records, libraryId: o.libraryId, actor: o.actor, outboxDir: o.outboxDir, statePath: o.statePath})
      const merge = directStore(t, {closeIt: false})
      const wrapped: MergeStore = {...merge, get actorId() { return t.actorId }, close: () => t.close()}
      merged.push(wrapped)
      return wrapped
    },
    setProfileLibrary: async (id, library) => void (await setProfileLibrary(deviceDir, id, library)),
    net: splitNet(netPortFor(() => undefined, () => []), () => mode.mergeNet(), 'server', localEmptyNet({newId: randomUUID})),
    fences: {enter: async () => undefined, leave: async () => undefined, blockers: async () => []},
    relaunch: () => void pc.relaunches++,
    push: (state) => combines.push(state as CombineState),
  })
  const service = new CombineService(engine)
  mode = new ServerMode({
    // what a PC keeps by default depends on its free space, which differs on every test machine
    freeBytes: async () => 500 * 1024 ** 3,
    deviceDir,
    box,
    deviceName: 'Bob PC',
    library: async () => library,
    combine: (op, args) => service.handle(op, args),
    holds: () => undefined,
    push: (event) => void pushes.push(event.state),
    link: {backoffMinMs: 50, backoffMaxMs: 200, heartbeatMs: 60_000},
    jobsPollMs: 100,
  })
  // a stopped combine is finished before the library opens (it switches the profile), exactly as keepfinBoot does
  await engine.recover()
  ;({current, folder, dir} = await readProfile(deviceDir))
  store = await open({root: folder.root, records: folder.records, libraryId: current.libraryId, actor: current.actorId, outboxDir: path.join(dir, 'outbox')})
  const library: ActiveServerLibrary = {libraryId: current.libraryId, name: current.name, root: folder.root, records: folder.records, replicaId: folder.replicaId, statePath: path.join(dir, 'state', 'library-state.v1.db'), store}
  await mode.start()
  const result: Pc = {
    deviceDir,
    root: folder.root,
    mode,
    store,
    library,
    pushes,
    combines,
    get relaunches() {
      return pc.relaunches
    },
    async put(n, title, space = WIRE_MUSIC) {
      const bytes = Buffer.from(`song ${n} ${title}`.repeat(50))
      const rel = `Music/${title}.wav`
      await fs.mkdir(path.join(folder.root, 'Music'), {recursive: true})
      await fs.writeFile(path.join(folder.root, rel), bytes)
      await store.apply([
        {kind: 'item.add', body: {item: uuidN(n), fields: {media: 'audio', title, space, addedAt: 0}}},
        {kind: 'item.revise', body: {item: uuidN(n), content: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, size: bytes.length, parents: []}},
        {kind: 'item.place', body: {item: uuidN(n), place: folder.replicaId, path: rel}},
      ])
      await store.flush()
    },
    titles: () => store.views().items.filter((i) => i.status !== 'deleted').map((i) => String(i.fields.title)).sort(),
    combine: (op, args = {}) => service.handle(op, {deviceId: 'server', ...args}),
    async stop() {
      await mode.close()
      for (const m of merged) await m.close().catch(() => undefined)
      await store.close().catch(() => undefined)
    },
    boot: async () => bootPc(deviceDir, root, clock, pc.relaunches),
  }
  return result
}
