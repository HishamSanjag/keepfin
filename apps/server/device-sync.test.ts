// Apps that sync with the server: enrolling and revoking, the 401/410 rules, and the segment and file routes (spec 2.1-2.3).
import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type {AddressInfo} from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {Readable} from 'node:stream'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {personSyncSource, type PersonSyncSource} from '../../packages/engine/library/personSync.js'
import {noRoomMessage, refusal} from '../../packages/engine/library/storageLimit.js'
import type {PeerClient} from '../../packages/engine/net/client.js'
import {ServerClient, pullAsPost} from '../../packages/engine/server/serverClient.js'
import {formatVector, frame, listSegments, parseVector, vectorOf} from '../../packages/engine/net/segments.js'
import {netLibraryFor} from '../../packages/engine/net/storeLibrary.js'
import {syncLibrary} from '../../packages/engine/net/sync.js'
import {createKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {KeepfinStore} from '../../packages/engine/store/store.js'
import {Accounts} from './accounts.js'
import {Devices} from './devices.js'
import {createServer, type HostLike} from './http.js'
import {Sessions} from './sessions.js'
import {quietLogger, type Logger} from './log.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-devsync-'))
const lines: string[] = []
const logger: Logger = {...quietLogger, info: (_a, m) => void lines.push(`info ${m}`), warn: (_a, m) => void lines.push(`warn ${m}`), error: (_a, m) => void lines.push(`error ${m}`)}
const LIMIT = 100_000

const item = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let clock = 1_700_000_000_000
async function openStore(root: string, libraryId: string, state: string) {
  await createKeepfinFolder(root, {libraryId, replicaId: randomUUID(), now: new Date().toISOString(), hide: () => undefined})
  return KeepfinStore.open({root, libraryId, actor: randomUUID(), deviceDir: path.join(state, 'dev'), outboxDir: path.join(state, 'outbox'), newId: randomUUID, now: () => (clock += 1), flushIdleMs: 20, watch: false})
}
const add = (store: KeepfinStore, n: number, title: string) => store.apply([{kind: 'item.add', body: {item: item(n), fields: {media: 'audio', title}}}])
const titles = (store: KeepfinStore) => store.views().items.map((entry) => String(entry.fields.title)).sort()

const host: HostLike = {handle: async () => null, media: async () => new Response('', {status: 404}), mediaName: async () => undefined, importCookiesFile: async () => ({}), welcome: async () => undefined}
const served = new Map<string, string>()
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

let accounts: Accounts
let devices: Devices
let app: ReturnType<typeof createServer>
let base = ''
let ownerId = ''
let bobId = ''
let ownerLibrary = ''
let bobLibrary = ''
let ownerStore: KeepfinStore
let bobStore: KeepfinStore
let ownerRoot = ''
const stores: KeepfinStore[] = []

before(async () => {
  accounts = new Accounts({dir})
  ownerId = (await accounts.createOwner('Owner', 'correct horse battery')).id
  bobId = (await accounts.add(ownerId, {name: 'Bob', password: 'bobs long password'})).id
  ownerLibrary = randomUUID()
  bobLibrary = randomUUID()
  ownerRoot = path.join(dir, 'owner', 'Keepfin')
  ownerStore = await openStore(ownerRoot, ownerLibrary, path.join(dir, 'owner-state'))
  bobStore = await openStore(path.join(dir, 'bob', 'Keepfin'), bobLibrary, path.join(dir, 'bob-state'))
  stores.push(ownerStore, bobStore)
  const stored = new Map([[ownerId, {libraryId: ownerLibrary, root: ownerRoot, store: ownerStore}], [bobId, {libraryId: bobLibrary, root: path.join(dir, 'bob', 'Keepfin'), store: bobStore}]])
  const inner: PersonSyncSource = personSyncSource({libraryOf: async (id) => stored.get(id), ownedRoots: (id) => [path.join(stored.get(id)!.root, 'Music')]})
  // a file the library "holds": findContent also knows the ones the test registers
  const source: PersonSyncSource = {
    async libraryFor(id) {
      const mine = await inner.libraryFor(id)
      if (!mine || id !== ownerId) return mine
      return {...mine, lib: {...mine.lib, findContent: async (contentId) => served.get(contentId) ?? mine.lib.findContent(contentId)}}
    },
  }
  devices = new Devices({dir})
  const web = path.join(dir, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html></html>')
  app = createServer({
    host,
    accounts,
    sessions: new Sessions({dir}),
    devices,
    sync: {source, limits: (id) => ({storageLimit: id === ownerId ? LIMIT : undefined, used: 0}), room: (id, bytes) => (id === ownerId ? refusal(id, id, () => LIMIT, () => 0, bytes) : undefined)},
    webRoot: web,
    dataDir: dir,
    version: '1.0.0',
    logger,
  })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
})

after(async () => {
  await app.close()
  for (const store of stores) await store.close().catch(() => undefined)
  fs.rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

const call = (method: string, url: string, options: {token?: string; json?: unknown; body?: Buffer; headers?: Record<string, string>} = {}) =>
  fetch(base + url, {method, headers: {...(options.token ? {authorization: `Bearer ${options.token}`} : {}), ...(options.json ? {'content-type': 'application/json'} : {}), ...options.headers}, body: options.json ? JSON.stringify(options.json) : options.body && new Uint8Array(options.body)})

type Enrolled = {deviceId: string; token: string; personId: string; libraryId: string; serverId: string}
const enroll = async (person: string, password: string, name = 'Laptop'): Promise<Enrolled> => {
  const res = await call('POST', '/api/v1/devices', {json: {name, platform: 'windows', person, password}})
  assert.equal(res.status, 200)
  return (await res.json()) as Enrolled
}

/** The app's own sync code (net/sync.ts) talks to the server through this: paths mapped, bearer added. */
function adapter(token: string): PeerClient {
  const port = Number(new URL(base).port)
  return {
    request: (method: string, p: string, options: {body?: Buffer | string | Readable; contentLength?: number; headers?: Record<string, string>} = {}) =>
      new Promise((resolve, reject) => {
        const headers: Record<string, string | number> = {authorization: `Bearer ${token}`, ...options.headers}
        if (options.contentLength !== undefined) headers['content-length'] = options.contentLength
        const req = http.request({host: '127.0.0.1', port, method, path: p.replace(/^\/v1\//, '/api/v1/sync/'), headers}, (res) => resolve({status: res.statusCode ?? 0, headers: res.headers, res}))
        req.on('error', reject)
        if (options.body instanceof Readable) options.body.pipe(req)
        else req.end(options.body)
      }),
  } as unknown as PeerClient
}

test('enrolling by name and password, listing and revoking; tokens are never kept or logged', async () => {
  const wrong = await call('POST', '/api/v1/devices', {json: {name: 'X', platform: 'windows', person: 'Owner', password: 'nope'}})
  assert.equal(wrong.status, 401)
  const missing = await call('POST', '/api/v1/devices', {json: {name: '', platform: 'windows', person: 'Owner', password: 'correct horse battery'}})
  assert.equal(missing.status, 400)
  const mine = await enroll('Owner', 'correct horse battery')
  assert.equal(mine.personId, ownerId)
  assert.equal(mine.libraryId, ownerLibrary)
  assert.equal(mine.serverId, devices.serverId)
  assert.ok(!fs.readFileSync(path.join(dir, 'devices.json'), 'utf8').includes(mine.token), 'only a hash is stored')
  assert.ok(!lines.some((line) => line.includes(mine.token)), 'the token is not logged')
  assert.ok(lines.some((line) => line.includes('device enrolled')))
  assert.deepEqual(devices.list(ownerId).map((d) => d.name), ['Laptop'])

  const bob = await enroll('Bob', 'bobs long password', 'Phone')
  // a browser session lists and revokes; a member may not remove another person's device
  const signin = await fetch(base + '/api/v1/signin', {method: 'POST', headers: {'content-type': 'application/json', origin: base}, body: JSON.stringify({name: 'Bob', password: 'bobs long password'})})
  const cookie = (signin.headers.get('set-cookie') ?? '').split(';')[0]
  const listed = await (await fetch(base + '/api/v1/sessions', {headers: {cookie}})).json()
  assert.deepEqual(listed.sessions.filter((s: {kind: string}) => s.kind === 'device').map((s: {label: string}) => s.label), ['Phone'], 'the app is listed with the browsers')
  assert.equal((await fetch(`${base}/api/v1/sessions/${mine.deviceId}`, {method: 'DELETE', headers: {cookie, origin: base}})).status, 404)
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: mine.token})).status, 200)
  assert.equal((await fetch(`${base}/api/v1/sessions/${bob.deviceId}`, {method: 'DELETE', headers: {cookie, origin: base}})).status, 204)
  const gone = await call('GET', '/api/v1/sync/hello', {token: bob.token})
  assert.equal(gone.status, 410)
  assert.deepEqual(await gone.json(), {error: 'This device was removed.', reason: 'removed'})

  // an enrolled browser session needs the page's origin; the owner may remove anyone's device
  const again = await enroll('Bob', 'bobs long password', 'Tablet')
  const ownerSignin = await fetch(base + '/api/v1/signin', {method: 'POST', headers: {'content-type': 'application/json', origin: base}, body: JSON.stringify({name: 'Owner', password: 'correct horse battery'})})
  const ownerCookie = (ownerSignin.headers.get('set-cookie') ?? '').split(';')[0]
  assert.equal((await fetch(base + '/api/v1/devices', {method: 'POST', headers: {cookie: ownerCookie, 'content-type': 'application/json'}, body: JSON.stringify({name: 'x', platform: 'web'})})).status, 403, 'a cookie needs the origin check')
  assert.equal((await fetch(`${base}/api/v1/sessions/${again.deviceId}`, {method: 'DELETE', headers: {cookie: ownerCookie, origin: base}})).status, 204)
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: again.token})).status, 410)
})

test('unknown tokens are 401 and a removed person is 410; hello answers for the caller', async () => {
  assert.equal((await call('GET', '/api/v1/sync/hello')).status, 401, 'no token, no sync')
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: 'not-a-real-token'})).status, 401)
  const mine = await enroll('Owner', 'correct horse battery', 'Desktop')
  const hello = await (await call('GET', '/api/v1/sync/hello', {token: mine.token})).json()
  assert.equal(hello.libraryId, ownerLibrary)
  assert.equal(hello.personId, ownerId)
  assert.equal(hello.serverId, devices.serverId)
  assert.deepEqual(hello.limits, {storageLimit: LIMIT, used: 0})
})

test('a removed person\'s device gets 410 and is revoked', async () => {
  const dave = (await accounts.add(ownerId, {name: 'Dave', password: 'daves long password'})).id
  const stored = devices.enroll(dave, {name: 'Dave phone', platform: 'android'})
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: stored.token})).status, 404, 'no library: not found, but known')
  accounts.remove(ownerId, dave)
  const res = await call('GET', '/api/v1/sync/hello', {token: stored.token})
  assert.equal(res.status, 410)
  assert.equal((await res.json()).reason, 'removed')
  assert.equal(devices.list(dave).length, 0)
})

test('a device pulls, pushes its own work, and the server library shows it', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Sync laptop')
  await add(ownerStore, 1, 'Server song')
  await ownerStore.flush()
  const deviceRoot = path.join(dir, 'device', 'Keepfin')
  const deviceStore = await openStore(deviceRoot, ownerLibrary, path.join(dir, 'device-state'))
  stores.push(deviceStore)
  await add(deviceStore, 2, 'Device song')
  const lib = netLibraryFor(deviceStore, {libraryId: ownerLibrary, name: 'device', root: deviceRoot})
  const report = await syncLibrary(adapter(mine.token), lib)
  assert.equal(report.denied, undefined)
  assert.equal(report.pulled, 1)
  assert.equal(report.pushed, 1)
  assert.deepEqual(titles(deviceStore), ['Device song', 'Server song'])
  assert.deepEqual(titles(ownerStore), ['Device song', 'Server song'], 'the live library took the device\'s segment in')
  // a second pass has nothing to move
  const second = await syncLibrary(adapter(mine.token), lib)
  assert.deepEqual([second.pulled, second.pushed], [0, 0])
  assert.ok(lines.some((line) => line.includes('pushed 1 new segments')))
})

test('segments of another library are refused by name; another person\'s library is 403', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Careful laptop')
  const strangerRoot = path.join(dir, 'stranger', 'Keepfin')
  const stranger = await openStore(strangerRoot, randomUUID(), path.join(dir, 'stranger-state'))
  stores.push(stranger)
  await add(stranger, 9, 'Not yours')
  await stranger.flush()
  const files = await listSegments(strangerRoot)
  assert.ok(files.length > 0)
  const body = Buffer.concat(files.map((f) => frame(fs.readFileSync(f.file))))
  const push = await call('POST', `/api/v1/sync/libraries/${ownerLibrary}/segments`, {token: mine.token, body, headers: {'content-type': 'application/octet-stream'}})
  assert.equal(push.status, 200)
  const answer = await push.json()
  assert.equal(answer.stored, 0)
  assert.equal(answer.refused.length, files.length)
  assert.equal(answer.refused[0].reason, 'invalid')
  assert.ok(!titles(ownerStore).includes('Not yours'))
  assert.ok(lines.some((line) => line.startsWith('warn') && line.includes('refused')))
  assert.equal((await call('GET', `/api/v1/sync/libraries/${bobLibrary}/segments?vector=`, {token: mine.token})).status, 403)
  assert.equal((await call('POST', `/api/v1/sync/libraries/${bobLibrary}/segments`, {token: mine.token, body})).status, 403)
  assert.equal((await call('GET', `/api/v1/sync/libraries/${ownerLibrary}/checkpoint`, {token: mine.token})).status, 404)
  assert.equal((await call('GET', `/api/v1/sync/libraries/${ownerLibrary}/segments?vector=junk`, {token: mine.token})).status, 400)
})

test('a revision downloads with Range and answers like the device protocol', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Reader')
  const bytes = Buffer.from('0123456789abcdefghij')
  const file = path.join(ownerRoot, 'Music', 'read.bin')
  fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(file, bytes)
  served.set(`sha256:${sha(bytes)}`, file)
  const url = `/api/v1/sync/revisions/${sha(bytes)}`
  const whole = await call('GET', url, {token: mine.token})
  assert.equal(whole.status, 200)
  assert.deepEqual(Buffer.from(await whole.arrayBuffer()), bytes)
  const part = await call('GET', url, {token: mine.token, headers: {range: 'bytes=5-9'}})
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 5-9/20')
  assert.equal(await part.text(), '56789')
  const head = await call('HEAD', url, {token: mine.token})
  assert.equal(head.headers.get('content-length'), '20')
  assert.equal((await call('GET', url, {token: mine.token, headers: {range: 'bytes=50-60'}})).status, 416)
  assert.equal((await call('GET', `/api/v1/sync/revisions/${'0'.repeat(64)}`, {token: mine.token})).status, 404)
  assert.equal((await call('GET', '/api/v1/sync/revisions/zz', {token: mine.token})).status, 400)
  // Bob's token cannot read the owner's file
  const bob = await enroll('Bob', 'bobs long password', 'Bob reader')
  assert.equal((await call('GET', url, {token: bob.token})).status, 404)
})

test('an upload keeps a right file in an owned space and refuses a wrong hash, no room, and escaping paths', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Uploader')
  const bytes = Buffer.from('a file the phone made')
  const put = (hex: string, rel: string, body: Buffer) => call('PUT', `/api/v1/sync/revisions/${hex}?path=${encodeURIComponent(rel)}`, {token: mine.token, body})
  const ok = await put(sha(bytes), 'Music/made.bin', bytes)
  assert.equal(ok.status, 200)
  assert.deepEqual(fs.readFileSync(path.join(ownerRoot, 'Music', 'made.bin')), bytes)
  assert.equal((await put(sha(bytes), 'Music/made.bin', bytes)).status, 409, 'never over an existing file')

  const other = Buffer.from('different bytes')
  assert.equal((await put(sha(Buffer.from('xxxxxxxxxxxxxxx')), 'Music/wrong.bin', other)).status, 422)
  assert.ok(!fs.existsSync(path.join(ownerRoot, 'Music', 'wrong.bin')))
  assert.deepEqual(fs.readdirSync(path.join(ownerRoot, 'Music')).filter((name) => name.endsWith('.part')), [], 'no half file is left')

  const big = Buffer.alloc(LIMIT + 1, 7)
  const full = await put(sha(big), 'Music/big.bin', big)
  assert.equal(full.status, 507)
  assert.equal((await full.json()).error, noRoomMessage(0, LIMIT, big.length))

  for (const rel of ['../escape.bin', 'Music/../../escape.bin', '/etc/passwd', 'C:\\x.bin', 'Videos/outside.bin', '']) {
    assert.equal((await put(sha(bytes), rel, bytes)).status, 400, rel)
  }
  assert.ok(!fs.existsSync(path.join(dir, 'owner', 'escape.bin')))
  assert.ok(lines.some((line) => line.includes('outside its spaces')))
})

test('the events socket tells the app when its library publishes segments, and closes when the device is removed', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Listener')
  const ws = new WebSocket(`${base.replace('http', 'ws')}/api/v1/sync/events`, {headers: {authorization: `Bearer ${mine.token}`}})
  const messages: {t: string; library: string; vector: string}[] = []
  ws.on('message', (data) => messages.push(JSON.parse(String(data))))
  const closed = new Promise<number>((resolve) => ws.on('close', resolve))
  await new Promise((resolve, reject) => (ws.on('open', resolve), ws.on('error', reject)))
  while (!messages.length) await delay(20)
  assert.equal(messages[0].t, 'segments')
  assert.equal(messages[0].library, ownerLibrary)
  const before = messages.length
  await add(ownerStore, 40, 'Fresh song')
  await ownerStore.flush()
  const expected = formatVector(vectorOf(await listSegments(ownerRoot)))
  const end = Date.now() + 10_000
  while (Date.now() < end && messages.at(-1)?.vector !== expected) await delay(50)
  assert.ok(messages.length > before)
  assert.equal(messages.at(-1)?.vector, expected)
  devices.revoke(mine.deviceId)
  assert.equal(await closed, 4410)
  assert.equal((await new Promise<number>((resolve) => new WebSocket(`${base.replace('http', 'ws')}/api/v1/sync/events`, {headers: {authorization: `Bearer ${mine.token}`}}).on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0)))), 410)
})

test('a version vector with 1,000 actors pulls through POST (a URL that long is not safe), and the app client maps its GET to it', async () => {
  const mine = await enroll('Owner', 'correct horse battery', 'Long vector laptop')
  const vector = Array.from({length: 1000}, () => `${randomUUID()}:1`).join(',')
  const post = await call('POST', `/api/v1/sync/libraries/${ownerLibrary}/segments/pull`, {token: mine.token, json: {vector}})
  assert.equal(post.status, 200)
  assert.equal(post.headers.get('content-type'), 'application/x-keepfin-segments')
  const header = post.headers.get('x-keepfin-vector') ?? ''
  assert.ok(parseVector(header), 'the answer carries a vector that reads')
  await post.arrayBuffer()
  assert.equal((await call('POST', `/api/v1/sync/libraries/${ownerLibrary}/segments/pull`, {token: mine.token, json: {vector: 'junk'}})).status, 400)
  assert.equal((await call('POST', `/api/v1/sync/libraries/${bobLibrary}/segments/pull`, {token: mine.token, json: {vector}})).status, 403)
  // the app's client: the shared sync code asks with a GET; the client sends it as the POST
  const client = new ServerClient(base, mine.token)
  try {
    const answer = await client.request('GET', `/v1/libraries/${ownerLibrary}/segments?vector=${encodeURIComponent(vector)}`)
    assert.equal(answer.status, 200)
    assert.ok(parseVector(String(answer.headers['x-keepfin-vector'])), 'the client reads the vector')
    answer.res.resume()
  } finally {
    client.close()
  }
  assert.equal(pullAsPost('GET', '/v1/libraries/abc/segments?vector=a%3A1%2Cb%3A2', {}).path, '/v1/libraries/abc/segments/pull')
  assert.equal(pullAsPost('GET', '/v1/revisions/abc', {}).method, 'GET')
})

test('a reset password signs the apps out (401: sign in again), and a signed-out app does not lock out the others at its address', async () => {
  const signin = await fetch(base + '/api/v1/signin', {method: 'POST', headers: {'content-type': 'application/json', origin: base}, body: JSON.stringify({name: 'Owner', password: 'correct horse battery'})})
  const cookie = (signin.headers.get('set-cookie') ?? '').split(';')[0]
  const phone = await enroll('Owner', 'correct horse battery', 'Phone')
  const reset = await fetch(`${base}/api/v1/people/${ownerId}/password`, {method: 'POST', headers: {cookie, origin: base, 'content-type': 'application/json'}, body: JSON.stringify({password: 'correct horse battery'})})
  assert.equal(reset.status, 204)
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: phone.token})).status, 401)
  for (let i = 0; i < 30; i++) await call('GET', '/api/v1/sync/hello', {token: phone.token})
  const other = await enroll('Owner', 'correct horse battery', 'Other')
  assert.equal((await call('GET', '/api/v1/sync/hello', {token: other.token})).status, 200)
})
