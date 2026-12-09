// The Windows app's server mode against the real server handler: enrolling, the sync link (both ways, offline and back, removed), files, and joining.
import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import fs from 'node:fs'
import type {AddressInfo} from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {personSyncSource} from '../../packages/engine/library/personSync.js'
import {listSegments} from '../../packages/engine/net/segments.js'
import {netLibraryFor} from '../../packages/engine/net/storeLibrary.js'
import {syncLibrary} from '../../packages/engine/net/sync.js'
import {ServerAccount} from '../../packages/engine/server/serverAccount.js'
import {ServerClient} from '../../packages/engine/server/serverClient.js'
import {ServerFiles} from '../../packages/engine/server/serverFiles.js'
import {ServerLink, type ServerStatus} from '../../packages/engine/server/serverLink.js'
import {SERVER_DEVICE_ID, serverMergeNet} from '../../packages/engine/server/serverMergeNet.js'
import {createKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {KeepfinStore} from '../../packages/engine/store/store.js'
import {Accounts} from './accounts.js'
import {ownOf} from './filesKit.js'
import {Devices} from './devices.js'
import {createServer, type HostLike} from './http.js'
import {quietLogger} from './log.js'
import {Sessions} from './sessions.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-servermode-'))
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
const add = (store: KeepfinStore, n: number, title: string) => store.apply([{kind: 'item.add', body: {item: item(n), fields: {media: 'audio', title}}}])
const addWithFile = (store: KeepfinStore, n: number, title: string, rel: string, bytes: Buffer) =>
  store.apply([
    {kind: 'item.add', body: {item: item(n), fields: {media: 'audio', title}}},
    {kind: 'item.place', body: {item: item(n), place: item(900), path: rel}},
    {kind: 'item.revise', body: {item: item(n), content: `sha256:${sha(bytes)}`, size: bytes.length, parents: []}},
  ])
const titles = (store: KeepfinStore) => store.views().items.map((entry) => String(entry.fields.title))
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 15_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(25)
  }
  assert.fail(`timed out waiting for ${what}`)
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

test('connecting keeps the token only encrypted; a wrong password and a bad address are refused; disconnect forgets', async () => {
  const folder = path.join(dir, 'account')
  const account = new ServerAccount({dir: folder, box})
  await assert.rejects(account.connect(url, 'PC', 'Owner', 'wrong password'), /name or password/)
  await assert.rejects(account.connect('ftp://x', 'PC', 'Owner', 'x'), /not an address/)
  assert.equal(await account.connection(), undefined)
  const connection = await account.connect(`${url}/`, 'PC', 'Owner', 'correct horse battery')
  assert.equal(connection.url, url)
  assert.equal(connection.libraryId, ownerLibrary)
  assert.equal(connection.serverId, devices.serverId)
  const text = fs.readFileSync(path.join(folder, 'server.json'), 'utf8')
  const client = (await account.client())!
  const hello = await client.json<{libraryId: string}>('GET', '/api/v1/sync/hello')
  assert.equal(hello.libraryId, ownerLibrary)
  const token = [...Buffer.from(JSON.parse(text).token, 'base64').reverse().toString('utf8')].join('')
  assert.ok(token.length > 20 && !text.includes(token), 'the token is not in the file as plain text')
  assert.deepEqual(await account.connection(), connection)
  await account.disconnect()
  assert.equal(await account.connection(), undefined)
  assert.equal(await account.client(), undefined)
  client.close()
})

test('the link syncs both ways: an item added on each side appears on the other, by notice and by local change', async () => {
  const d = await device('Both ways')
  const seen: ServerStatus[] = []
  const link = new ServerLink({client: d.client, library: () => d.lib, serverId: d.connection.serverId, onStatus: (s) => seen.push(s), backoffMinMs: 50, backoffMaxMs: 200})
  link.start()
  try {
    await until(() => link.current().state === 'connected' && !!link.current().lastSyncAt, 'the first pass')
    await add(ownerStore, 101, 'From the server')
    await ownerStore.flush()
    await until(() => titles(d.store).includes('From the server'), 'the server item on the device')
    await add(d.store, 102, 'From the PC')
    await d.store.flush()
    await until(() => titles(ownerStore).includes('From the PC'), 'the device item on the server')
    assert.ok(seen.some((s) => s.state === 'syncing'))
  } finally {
    await link.stop()
    d.client.close()
  }
})

test('server down: the link says offline, and syncs by itself when the server is back', async () => {
  const d = await device('Flaky')
  let down = false
  const flaky = {
    json: ((...args: Parameters<ServerClient['json']>) => (down ? Promise.reject(new Error('The server did not answer.')) : d.client.json(...args))) as ServerClient['json'],
    events: d.client.events.bind(d.client),
    asPeer: () => ({request: (...args: Parameters<ServerClient['request']>) => (down ? Promise.reject(new Error('The server did not answer.')) : d.client.request(...args))}) as never,
  }
  const link = new ServerLink({client: flaky, library: () => d.lib, backoffMinMs: 30, backoffMaxMs: 100})
  link.start()
  try {
    await until(() => link.current().state === 'connected', 'connected')
    down = true
    link.syncNow()
    await until(() => link.current().state === 'offline', 'offline')
    await add(ownerStore, 201, 'While you were away')
    await ownerStore.flush()
    down = false
    await until(() => titles(d.store).includes('While you were away'), 'the catch-up after the server came back')
    await until(() => link.current().state === 'connected', 'connected again')
  } finally {
    await link.stop()
    d.client.close()
  }
})

test('a removed device ends in "removed" and its library is untouched', async () => {
  const d = await device('Soon removed')
  await add(d.store, 301, 'Mine alone')
  const link = new ServerLink({client: d.client, library: () => d.lib, backoffMinMs: 30})
  link.start()
  try {
    await until(() => link.current().state === 'connected', 'connected')
    devices.revoke(d.connection.deviceId)
    link.syncNow()
    await until(() => link.current().state === 'removed', 'removed')
    assert.ok(titles(d.store).includes('Mine alone'))
    assert.ok(fs.existsSync(d.root))
    await delay(150)
    assert.equal(link.current().state, 'removed', 'it stays stopped')
  } finally {
    await link.stop()
    d.client.close()
  }
})

test('files: one only on the server comes down hash-checked, one only on the PC goes up, and no room is listed', async () => {
  const d = await device('Files')
  const down = Buffer.from('bytes that only the server has')
  const up = Buffer.from('bytes that only the PC has')
  const big = Buffer.alloc(ROOM_LIMIT + 1, 3)
  fs.mkdirSync(path.join(ownerRoot, 'Music'), {recursive: true})
  fs.writeFileSync(path.join(ownerRoot, 'Music', 'down.bin'), down)
  await addWithFile(ownerStore, 401, 'Down', 'Music/down.bin', down)
  await ownerStore.flush()
  fs.mkdirSync(path.join(d.root, 'Music'), {recursive: true})
  fs.writeFileSync(path.join(d.root, 'Music', 'up.bin'), up)
  fs.writeFileSync(path.join(d.root, 'Music', 'big.bin'), big)
  await addWithFile(d.store, 402, 'Up', 'Music/up.bin', up)
  await addWithFile(d.store, 403, 'Big', 'Music/big.bin', big)
  await d.store.flush()
  assert.equal((await syncLibrary(d.client.asPeer(), d.lib)).denied, undefined)
  const files = new ServerFiles({client: d.client, lib: d.lib, store: d.store, ...d.own})
  const signal = new AbortController().signal
  const report = await files.run(signal)
  assert.equal(report.downloaded, 1)
  assert.equal(report.uploaded, 1)
  assert.deepEqual(fs.readFileSync(path.join(d.root, 'Music', 'down.bin')), down)
  assert.deepEqual(fs.readFileSync(path.join(ownerRoot, 'Music', 'up.bin')), up)
  assert.deepEqual(files.notOnServer().map((entry) => [entry.item, entry.message]), [[item(403), NO_ROOM]])
  assert.ok(!fs.existsSync(path.join(ownerRoot, 'Music', 'big.bin')))
  assert.ok(fs.existsSync(path.join(d.root, 'Music', 'big.bin')), 'the local file stays')
  assert.equal(report.pending, 0, 'no room is not "pending"')
  const again = await files.run(signal)
  assert.deepEqual([again.downloaded, again.uploaded], [0, 0])
  d.client.close()
})

test('a download whose bytes do not match is refused and leaves no file in place', async () => {
  const d = await device('Hash')
  const real = Buffer.from('the real bytes of this song')
  fs.mkdirSync(path.join(ownerRoot, 'Music'), {recursive: true})
  fs.writeFileSync(path.join(ownerRoot, 'Music', 'liar.bin'), Buffer.from('other bytes of the same length'))
  await addWithFile(ownerStore, 410, 'Liar', 'Music/liar.bin', real) // the library says one hash, the file on the server is another
  await ownerStore.flush()
  await syncLibrary(d.client.asPeer(), d.lib)
  const files = new ServerFiles({client: d.client, lib: d.lib, store: d.store, ...d.own})
  await files.run(new AbortController().signal)
  assert.ok(!fs.existsSync(path.join(d.root, '.keepfin', 'server-parts', `${sha(real)}.part`)))
  assert.ok(!fs.existsSync(path.join(d.root, 'Music', 'liar.bin')))
  d.client.close()
})

test('Combine can join the server: its library arrives under the records root and the server is the one device', async () => {
  const d = await device('Combiner')
  await add(ownerStore, 501, 'Server side song')
  await ownerStore.flush()
  let online = true
  const net = serverMergeNet({client: d.client, libraryId: d.connection.libraryId, serverName: 'Home server', holds: () => undefined, online: () => online})
  assert.deepEqual(net.offer(SERVER_DEVICE_ID), {libraryId: ownerLibrary, name: 'Home server'})
  assert.equal(net.offer('someone else'), undefined)
  assert.equal(net.deviceName(SERVER_DEVICE_ID), 'Home server')
  assert.equal(net.reachable(ownerLibrary), true)
  online = false
  assert.equal(net.reachable(ownerLibrary), false)
  online = true
  const target = path.join(dir, 'combine', 'Keepfin')
  await createKeepfinFolder(target, {libraryId: randomUUID(), replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  const records = `libraries/${ownerLibrary}`
  const progress: number[] = []
  const joined = await net.join(SERVER_DEVICE_ID, ownerLibrary, 'Home server', {root: target, records, recordFile: path.join(dir, 'combine', 'join.json')}, (segments) => progress.push(segments))
  assert.equal(joined.libraryId, ownerLibrary)
  assert.equal(joined.hostActor, ownerStore.actorId, 'the server names its own actor')
  assert.ok((await listSegments(target, records)).length > 0)
  assert.ok(progress.length > 0)
  d.client.close()
})

test('the inventory route lists the person\'s folder', async () => {
  const d = await device('Lister')
  const response = await d.client.request('GET', `/v1/libraries/${ownerLibrary}/inventory`)
  assert.equal(response.status, 200)
  const text = await new Promise<string>((resolve) => {
    let body = ''
    response.res.on('data', (chunk) => (body += chunk)).on('end', () => resolve(body))
  })
  assert.ok(text.includes('up.bin') || text.includes('down.bin') || response.headers['x-keepfin-count'] !== undefined)
  const other = await d.client.request('GET', `/v1/libraries/${randomUUID()}/inventory`)
  other.res.resume()
  assert.equal(other.status, 403)
  d.client.close()
})
