// What this PC keeps of the server's files and the several addresses, against the real server handler.
import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import fs from 'node:fs'
import type {AddressInfo} from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {personSyncSource} from '../../packages/engine/library/personSync.js'
import {netLibraryFor} from '../../packages/engine/net/storeLibrary.js'
import {syncLibrary} from '../../packages/engine/net/sync.js'
import {ServerAccount} from '../../packages/engine/server/serverAccount.js'
import {ServerFiles} from '../../packages/engine/server/serverFiles.js'
import {KeepStore} from '../../packages/engine/server/serverKeep.js'
import {pickAddress} from '../../packages/engine/server/serverAddresses.js'
import {createKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {KeepfinStore} from '../../packages/engine/store/store.js'
import {Accounts} from './accounts.js'
import {ownOf} from './filesKit.js'
import {Devices} from './devices.js'
import {createServer, type HostLike} from './http.js'
import {quietLogger} from './log.js'
import {Sessions} from './sessions.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-servkeep-'))
const item = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}
const host: HostLike = {handle: async () => null, media: async () => new Response('', {status: 404}), mediaName: async () => undefined, importCookiesFile: async () => ({}), welcome: async () => undefined}
const NO_ROOM = 'There is no room for this file on the server.'
const ROOM_LIMIT = 5000

let clock = 1_700_000_000_000
const stores: KeepfinStore[] = []
async function openStore(root: string, libraryId: string, state: string) {
  await createKeepfinFolder(root, {libraryId, replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  const store = await KeepfinStore.open({root, libraryId, actor: randomUUID(), deviceDir: path.join(state, 'dev'), outboxDir: path.join(state, 'outbox'), newId: randomUUID, now: () => (clock += 1), flushIdleMs: 20, watch: false})
  stores.push(store)
  return store
}

let devices: Devices
let app: ReturnType<typeof createServer>
let url = ''
let ownerLibrary = ''
let ownerRoot = ''
let ownerStore: KeepfinStore
let n = 0

before(async () => {
  const accounts = new Accounts({dir})
  const ownerId = (await accounts.createOwner('Owner', 'correct horse battery')).id
  ownerLibrary = randomUUID()
  ownerRoot = path.join(dir, 'owner', 'Keepfin')
  ownerStore = await openStore(ownerRoot, ownerLibrary, path.join(dir, 'owner-state'))
  const source = personSyncSource({libraryOf: async (id) => (id === ownerId ? {libraryId: ownerLibrary, root: ownerRoot, store: ownerStore} : undefined), ownedRoots: () => [path.join(ownerRoot, 'Music')]})
  devices = new Devices({dir})
  const web = path.join(dir, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html></html>')
  app = createServer({
    host,
    accounts,
    sessions: new Sessions({dir}),
    devices,
    sync: {source, limits: () => ({used: 0}), room: (_id, bytes) => (bytes > ROOM_LIMIT ? NO_ROOM : undefined)},
    webRoot: web,
    dataDir: dir,
    version: '1.0.0',
    logger: quietLogger,
  })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
})

after(async () => {
  await app.close()
  for (const store of stores) await store.close().catch(() => undefined)
  fs.rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

/** A device: its own account folder, an enrolled client and a store of the person's library. */
async function device(name: string) {
  const id = ++n
  const account = new ServerAccount({dir: path.join(dir, `app-${id}`), box})
  const connection = await account.connect(url, name, 'Owner', 'correct horse battery')
  const client = (await account.client())!
  const root = path.join(dir, `device-${id}`, 'Keepfin')
  const store = await openStore(root, connection.libraryId, path.join(dir, `device-state-${id}`))
  const lib = netLibraryFor(store, {libraryId: connection.libraryId, name: 'mine', root})
  return {account, connection, client, root, store, lib, own: await ownOf(root, path.join(dir, `device-state-${id}`), store)}
}

// ---- what this PC keeps (spec 4) ----
const NOW = 1_800_000_000_000
const DAY = 86_400_000
const SIZE = 1000
const bytesOf = (n: number, size = SIZE) => Buffer.alloc(size, n)
const withFile = (store: KeepfinStore, n: number, rel: string, bytes: Buffer, fields: Record<string, unknown> = {}) =>
  store.apply([
    {kind: 'item.add', body: {item: item(n), fields: {media: 'audio', title: `Song ${n}`, ...fields}}},
    {kind: 'item.place', body: {item: item(n), place: item(900), path: rel}},
    {kind: 'item.revise', body: {item: item(n), content: `sha256:${sha(bytes)}`, size: bytes.length, parents: []}},
  ])
/** Songs only the server holds: the file on the server, the item in the person's library. */
async function serverSongs(first: number, count: number, fields: (i: number) => Record<string, unknown> = () => ({})) {
  fs.mkdirSync(path.join(ownerRoot, 'Music'), {recursive: true})
  for (let i = 0; i < count; i++) {
    const rel = `Music/k${first + i}.bin`
    fs.writeFileSync(path.join(ownerRoot, rel), bytesOf(first + i))
    await withFile(ownerStore, first + i, rel, bytesOf(first + i), fields(i))
  }
  await ownerStore.flush()
}
const has = (d: {root: string}, n: number) => fs.existsSync(path.join(d.root, 'Music', `k${n}.bin`))
const keepOf = async (d: {account: ServerAccount; connection: {libraryId: string}}, choice: Parameters<KeepStore['setChoice']>[0]) => {
  const keep = new KeepStore(path.join(dir, `keep-${++n}`), d.connection.libraryId)
  await keep.setChoice(choice)
  return keep
}
const filesFor = (d: Awaited<ReturnType<typeof device>>, keep: KeepStore, free = Number.MAX_SAFE_INTEGER) => new ServerFiles({client: d.client, lib: d.lib, store: d.store, ...d.own, keep, freeBytes: async () => free, now: () => NOW})
const stop = new AbortController().signal

test('keep everything fetches every file', async () => {
  const d = await device('KeepAll')
  await serverSongs(1100, 3)
  await syncLibrary(d.client.asPeer(), d.lib)
  const files = filesFor(d, await keepOf(d, {mode: 'everything'}))
  const report = await files.run(stop)
  assert.equal(report.downloaded >= 3, true)
  for (const k of [1100, 1101, 1102]) assert.ok(has(d, k))
  assert.equal(files.keepState()?.mode, 'everything')
  d.client.close()
})

test('with plenty of free space and no choice, the default is keep everything; with little it is the automatic part at 20 % of the free space', async () => {
  const d = await device('Default')
  await serverSongs(1200, 2)
  await syncLibrary(d.client.asPeer(), d.lib)
  const roomy = filesFor(d, await keepOf(d, {}), 500 * 1024 ** 3)
  await roomy.run(stop)
  assert.equal(roomy.keepState()?.mode, 'everything')
  assert.equal(roomy.keepState()?.chosen, false)
  const tight = filesFor(d, await keepOf(d, {}), 10_000)
  await tight.run(stop)
  assert.deepEqual([tight.keepState()?.mode, tight.keepState()?.capBytes], ['auto', 2000])
  d.client.close()
})

test('automatic with a size fetches the most recently played first and stops at the cap', async () => {
  const d = await device('Auto')
  // four songs of 1000 bytes; the later the number, the more recently played
  await serverSongs(1300, 4, (i) => ({lastPlayedAt: NOW - (4 - i) * DAY}))
  await syncLibrary(d.client.asPeer(), d.lib)
  const files = filesFor(d, await keepOf(d, {mode: 'auto', capBytes: 2500}))
  await files.run(stop)
  assert.deepEqual([1300, 1301, 1302, 1303].map((k) => has(d, k)), [false, false, true, true])
  assert.equal(files.keepState()?.mode, 'auto')
  d.client.close()
})

test('an always-kept space is fetched even over the size; the rest waits for the cap', async () => {
  const d = await device('Always')
  await serverSongs(1400, 4, (i) => ({space: i < 2 ? 'space-a' : 'space-b', lastPlayedAt: NOW - DAY}))
  await syncLibrary(d.client.asPeer(), d.lib)
  const keep = await keepOf(d, {mode: 'auto', capBytes: 500})
  await keep.setAlways('space', 'space-a', true)
  const files = filesFor(d, keep)
  await files.run(stop)
  assert.deepEqual([1400, 1401, 1402, 1403].map((k) => has(d, k)), [true, true, false, false])
  assert.equal(files.keepState()?.alwaysBytes, 2 * SIZE)
  d.client.close()
})

test('removal takes only automatic files the server holds, oldest played first, and never an unuploaded one or the item', async () => {
  const d = await device('Evict')
  fs.mkdirSync(path.join(d.root, 'Music'), {recursive: true})
  const huge = bytesOf(9, ROOM_LIMIT + 1000) // the server has no room for it: only this PC holds it
  for (const [k, age] of [[1500, 5], [1501, 4], [1502, 1]] as const) {
    fs.writeFileSync(path.join(d.root, 'Music', `k${k}.bin`), bytesOf(k))
    await withFile(d.store, k, `Music/k${k}.bin`, bytesOf(k), {lastPlayedAt: NOW - age * DAY})
  }
  fs.writeFileSync(path.join(d.root, 'Music', 'k1503.bin'), huge)
  await withFile(d.store, 1503, 'Music/k1503.bin', huge, {lastPlayedAt: NOW - 30 * DAY})
  await d.store.flush()
  await syncLibrary(d.client.asPeer(), d.lib)
  const keep = await keepOf(d, {mode: 'everything'})
  await filesFor(d, keep).run(stop) // everything goes up (the big one is refused)
  await keep.setChoice({mode: 'auto', capBytes: 1500})
  const files = filesFor(d, keep)
  await files.run(stop)
  // 1502 (most recent) is the automatic pick that fits; the older confirmed ones go; the one only this PC holds stays
  assert.deepEqual([1500, 1501, 1502, 1503].map((k) => has(d, k)), [false, false, true, true])
  assert.ok(d.store.views().items.some((entry) => entry.id === item(1500) && entry.status === 'present'), 'the item stays in the library')
  d.client.close()
})

test('the first address does not answer and the second does: that one is used; another server\'s answer does not count', async () => {
  const d = await device('Addresses')
  const dead = 'http://127.0.0.1:1'
  assert.equal(await pickAddress(d.client, [dead, url], {serverId: d.connection.serverId, staggerMs: 20, timeoutMs: 2000}), url)
  await assert.rejects(pickAddress(d.client, [dead, url], {serverId: 'someone-else', staggerMs: 20, timeoutMs: 2000}), /answers|reached/)
  await assert.rejects(pickAddress(d.client, [dead], {timeoutMs: 500}), /reached/)
  assert.equal(await pickAddress(d.client, [dead, url], {last: url, staggerMs: 20}), url, 'the last good one is asked first')
  d.client.close()
})

test('a connection saved with one address reads as a list of one; addresses are added and the last one stays', async () => {
  const d = await device('Migrate')
  const file = path.join(dir, `app-${n}`, 'server.json')
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete stored.addresses
  fs.writeFileSync(file, JSON.stringify(stored))
  assert.deepEqual((await d.account.connection())?.addresses, [url])
  await d.account.addAddress('http://my-server.tail1234.ts.net:8420')
  assert.equal((await d.account.connection())?.addresses.length, 2)
  await d.account.removeAddress(url)
  const rest = await d.account.connection()
  assert.deepEqual(rest?.addresses, ['http://my-server.tail1234.ts.net:8420'])
  assert.equal(rest?.url, 'http://my-server.tail1234.ts.net:8420', 'the address in use moves with a removed one')
  await assert.rejects(d.account.removeAddress('http://my-server.tail1234.ts.net:8420'), /last address/)
  d.client.close()
})

test('making room asks the server again: a file it lost since is never removed here', async () => {
  const d = await device('Lost')
  await serverSongs(1600, 2, (i) => ({lastPlayedAt: NOW - (5 - i) * DAY}))
  await syncLibrary(d.client.asPeer(), d.lib)
  const keep = await keepOf(d, {mode: 'everything'})
  const files = filesFor(d, keep)
  await files.run(stop) // both are here, and the server was seen to hold them
  assert.deepEqual([1600, 1601].map((k) => has(d, k)), [true, true])
  fs.rmSync(path.join(ownerRoot, 'Music', 'k1600.bin'))
  await keep.setChoice({mode: 'auto', capBytes: 1})
  await files.run(stop)
  assert.equal(has(d, 1600), true, 'the only copy left stays')
  assert.equal(has(d, 1601), false, 'the one the server still holds goes')
  d.client.close()
})

test('a file got on purpose is never taken to make room, until it is let go', async () => {
  const d = await device('Got')
  await serverSongs(1700, 2)
  await syncLibrary(d.client.asPeer(), d.lib)
  const keep = await keepOf(d, {mode: 'auto', capBytes: 1})
  const files = filesFor(d, keep)
  await keep.noteGot(item(1700))
  assert.equal(await files.fetchItem(item(1700), stop), 'ok')
  assert.equal(await files.fetchItem(item(1701), stop), 'ok')
  await files.run(stop)
  assert.deepEqual([1700, 1701].map((k) => has(d, k)), [true, false])
  await keep.setLetGo([item(1700)], true)
  assert.deepEqual((await keep.read()).got, [])
  d.client.close()
})

test('a different file standing where the item goes is left alone and never counted as the item', async () => {
  const d = await device('Taken')
  await serverSongs(1800, 2)
  await syncLibrary(d.client.asPeer(), d.lib)
  fs.mkdirSync(path.join(d.root, 'Music'), {recursive: true})
  const mine = path.join(d.root, 'Music', 'k1800.bin')
  fs.writeFileSync(mine, 'my own recording')
  fs.writeFileSync(path.join(d.root, 'Music', 'k1801.bin'), bytesOf(1801)) // the same content, copied by hand
  const files = filesFor(d, await keepOf(d, {mode: 'everything'}))
  assert.equal(await files.fetchItem(item(1800), stop), 'missing')
  assert.equal(await files.fetchItem(item(1801), stop), 'ok')
  assert.equal(fs.readFileSync(mine, 'utf8'), 'my own recording')
  assert.equal(d.store.views().placements[item(1800)]?.[d.own.replicaId], undefined)
  d.client.close()
})

test('making room reads both files: a damaged one on the server, or a changed one here, keeps the copy on this PC', async () => {
  const d = await device('Damaged')
  await serverSongs(1900, 3)
  await syncLibrary(d.client.asPeer(), d.lib)
  const keep = await keepOf(d, {mode: 'everything'})
  const files = filesFor(d, keep)
  await files.run(stop)
  assert.deepEqual([1900, 1901, 1902].map((k) => has(d, k)), [true, true, true])
  fs.writeFileSync(path.join(ownerRoot, 'Music', 'k1900.bin'), Buffer.alloc(SIZE, 7)) // damaged on the server, the same size
  const edited = path.join(d.root, 'Music', 'k1901.bin')
  fs.writeFileSync(edited, Buffer.alloc(SIZE, 8)) // changed on this PC, the same size
  await keep.setChoice({mode: 'auto', capBytes: 1})
  await files.run(stop)
  assert.deepEqual([1900, 1901, 1902].map((k) => has(d, k)), [true, true, false])
  assert.deepEqual(fs.readFileSync(edited), Buffer.alloc(SIZE, 8))
  d.client.close()
})
