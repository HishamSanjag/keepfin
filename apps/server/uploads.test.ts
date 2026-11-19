// Resumable uploads against a real host: permissions, limits, chunks with a gap, resuming, import into a space, cleanup, cancel.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {PassThrough} from 'node:stream'
import {after, before, test} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {Accounts} from './accounts.js'
import {createServer} from './http.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions} from './sessions.js'
import {Uploads, parseRange, safeName, subfolderOf} from './uploads.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-upl-'))
const config = path.join(root, 'config')
const media = path.join(root, 'media')
const dataDir = path.join(config, 'server')
let host: Host
let people: People
let app: ReturnType<typeof createServer>
let uploads: Uploads
let base = ''
let owner = ''
let plain = ''
let helper = ''
let spaceFolder = ''
let freeSpace = Number.MAX_SAFE_INTEGER

/** A one-second silent 8 kHz WAV; the byte value makes each file different. */
function wav(fill: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + 8000, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(8000, 40)
  return Buffer.concat([header, Buffer.alloc(8000, fill)])
}

const call = (method: string, url: string, cookie: string, body?: unknown, origin: string | null = base) =>
  fetch(base + url, {
    method,
    headers: {...(origin ? {Origin: origin} : {}), cookie, ...(body !== undefined ? {'Content-Type': 'application/json'} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const create = async (cookie: string, name: string, size: number, extra: Record<string, unknown> = {}) =>
  call('POST', '/api/v1/uploads', cookie, {space: 'music', name, size, ...extra})
const put = (cookie: string, id: string, data: Buffer, start: number, total: number) =>
  fetch(`${base}/api/v1/uploads/${id}`, {
    method: 'PUT',
    headers: {Origin: base, cookie, 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${start}-${start + data.length - 1}/${total}`},
    body: new Uint8Array(data),
  })
const head = (cookie: string, id: string) => fetch(`${base}/api/v1/uploads/${id}`, {method: 'HEAD', headers: {cookie}})
let primary: Primary
const items = async () => ((await host.handle({op: 'libraryState'}, {personId: primary.get()!, role: 'owner'})) as LibrarySnapshot).items

before(async () => {
  fs.mkdirSync(dataDir, {recursive: true})
  await ensureMediaFolder({config, media})
  people = new People({dir: path.join(config, 'people')})
  primary = new Primary(dataDir)
  host = await startHost(serverPlatform({config, media, version: '1.0.0'}), () => {}, {primaryPersonId: () => primary.get() ?? 'local', people})
  spaceFolder = host.spaceFolder('music')!
  uploads = new Uploads({dir: path.join(dataDir, 'uploads'), host, mediaRoot: media, limitBytes: 1024 * 1024, freeBytes: async () => freeSpace})
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  app = createServer({host, accounts: new Accounts({dir: dataDir}), sessions: new Sessions({dir: dataDir}), primary, people, dataDir, webRoot: web, version: '1', setupCode: 'abc12345', mediaRoot: media, uploads})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  owner = cookieOf(await call('POST', '/api/v1/setup', '', {name: 'Boss', password: 'boss-password-1', code: 'abc12345'}))
  // the owner shares Music with everyone at Add, so members may upload into it
  await host.handle({op: 'spaceAccess', id: 'music', access: {everyone: 'add'}}, {personId: primary.get()!, role: 'owner'})
  await call('POST', '/api/v1/people', owner, {name: 'Sam', password: 'sam-password-1', role: 'person', permissions: {upload: false}})
  await call('POST', '/api/v1/people', owner, {name: 'Hana', password: 'hana-password-1', role: 'person', permissions: {upload: true}})
  plain = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Sam', password: 'sam-password-1'}))
  helper = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Hana', password: 'hana-password-1'}))
})
after(async () => {
  await app.close()
  await host.close()
  people.closeAll()
  fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

test('creating needs a session, the page origin and the upload switch', async () => {
  assert.equal((await create('', 'a.wav', 100)).status, 401)
  assert.equal((await call('POST', '/api/v1/uploads', owner, {space: 'music', name: 'a.wav', size: 100}, null)).status, 403)
  assert.equal((await create(plain, 'a.wav', 100)).status, 403)
  const made = await create(helper, 'a.wav', 100)
  assert.equal(made.status, 200)
  await call('DELETE', `/api/v1/uploads/${((await made.json()) as {id: string}).id}`, helper)
})

test('the name, size, space and free disk are checked', async () => {
  assert.equal((await create(owner, 'notes.txt', 100)).status, 400)
  assert.equal((await create(owner, '..', 100)).status, 400)
  assert.equal((await create(owner, 'a.wav', 0)).status, 400)
  assert.equal((await create(owner, 'a.wav', 1.5)).status, 400)
  assert.equal((await create(owner, 'a.wav', 2 * 1024 * 1024)).status, 413)
  assert.equal((await create(owner, 'a.wav', 100, {space: 'nope'})).status, 400)
  freeSpace = 500
  assert.equal((await create(owner, 'a.wav', 100)).status, 507)
  freeSpace = Number.MAX_SAFE_INTEGER
})

test('chunks go in order: a gap gets 409 with the offset, HEAD says where to resume, the last chunk imports', async () => {
  const data = wav(10)
  const {id} = (await (await create(owner, 'first.wav', data.length)).json()) as {id: string}
  assert.deepEqual(await (await put(owner, id, data.subarray(0, 4000), 0, data.length)).json(), {offset: 4000})
  const gap = await put(owner, id, data.subarray(6000), 6000, data.length)
  assert.equal(gap.status, 409)
  assert.equal(gap.headers.get('upload-offset'), '4000')
  assert.equal(((await gap.json()) as {offset: number}).offset, 4000)
  assert.equal((await head(owner, id)).headers.get('upload-offset'), '4000')
  const last = (await (await put(owner, id, data.subarray(4000), 4000, data.length)).json()) as {done: boolean; added: string[]; skipped: number}
  assert.equal(last.done, true)
  assert.equal(last.added.length, 1)
  assert.equal(last.skipped, 0)
  assert.deepEqual(fs.readFileSync(path.join(spaceFolder, 'first.wav')), data)
  assert.ok((await items()).some((item) => item.id === last.added[0]))
  assert.equal((await head(owner, id)).status, 404)
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'uploads')), [])
})

test('a folder path keeps its subfolders and the same content is skipped', async () => {
  const data = wav(20)
  const send = async (name: string, relativePath: string) => {
    const {id} = (await (await create(owner, name, data.length, {relativePath})).json()) as {id: string}
    return (await (await put(owner, id, data, 0, data.length)).json()) as {added: string[]; skipped: number}
  }
  const first = await send('track.wav', 'Album/Disc 1/track.wav')
  assert.equal(first.added.length, 1)
  assert.ok(fs.existsSync(path.join(spaceFolder, 'Album', 'Disc 1', 'track.wav')))
  const again = await send('copy.wav', 'Other/copy.wav')
  assert.deepEqual([again.added.length, again.skipped], [0, 1])
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'uploads')), [])
})

test('a chunk that is shorter or longer than announced is refused', async () => {
  const {id} = (await (await create(owner, 'odd.wav', 5000)).json()) as {id: string}
  const short = await fetch(`${base}/api/v1/uploads/${id}`, {
    method: 'PUT',
    headers: {Origin: base, cookie: owner, 'Content-Type': 'application/octet-stream', 'Content-Range': 'bytes 0-999/5000'},
    body: Buffer.alloc(500),
  })
  assert.equal(short.status, 400)
  const long = await fetch(`${base}/api/v1/uploads/${id}`, {
    method: 'PUT',
    headers: {Origin: base, cookie: owner, 'Content-Type': 'application/octet-stream', 'Content-Range': 'bytes 500-599/5000'},
    body: Buffer.alloc(500),
  })
  assert.equal(long.status, 400)
  assert.equal((await fetch(`${base}/api/v1/uploads/${id}`, {method: 'PUT', headers: {Origin: base, cookie: owner}, body: Buffer.alloc(5)})).status, 400)
  await call('DELETE', `/api/v1/uploads/${id}`, owner)
})

test('an upload belongs to the person who started it', async () => {
  const {id} = (await (await create(helper, 'mine.wav', 100)).json()) as {id: string}
  assert.equal((await head(owner, id)).status, 404)
  assert.equal((await call('DELETE', `/api/v1/uploads/${id}`, owner)).status, 404)
  assert.equal((await head(helper, id)).status, 200)
  assert.equal((await call('DELETE', `/api/v1/uploads/${id}`, helper)).status, 200)
  assert.equal((await head(helper, id)).status, 404)
})

test('at most four uploads are open for one person', async () => {
  const ids: string[] = []
  for (let n = 0; n < 4; n++) ids.push(((await (await create(owner, `p${n}.wav`, 100)).json()) as {id: string}).id)
  assert.equal((await create(owner, 'p5.wav', 100)).status, 429)
  for (const id of ids) await call('DELETE', `/api/v1/uploads/${id}`, owner)
  assert.equal((await create(owner, 'p6.wav', 100).then(async (res) => (await call('DELETE', `/api/v1/uploads/${((await res.json()) as {id: string}).id}`, owner)).status)), 200)
})

test('unfinished uploads older than a day are swept', async () => {
  const {id} = (await (await create(owner, 'old.wav', 100)).json()) as {id: string}
  const part = path.join(dataDir, 'uploads', `${id}.part`)
  uploads.sweep()
  assert.ok(fs.existsSync(part))
  const old = new Date(Date.now() - 25 * 3600_000)
  fs.utimesSync(part, old, old)
  // the record's own creation time is recent, but the part file has not been touched, so check the stricter case too
  const meta = path.join(dataDir, 'uploads', `${id}.json`)
  fs.writeFileSync(meta, JSON.stringify({...JSON.parse(fs.readFileSync(meta, 'utf8')), created: Date.now() - 25 * 3600_000}))
  const reopened = new Uploads({dir: path.join(dataDir, 'uploads'), host})
  reopened.sweep()
  assert.equal(fs.existsSync(part), false)
  assert.equal(fs.existsSync(meta), false)
})

test('a dropped connection keeps what arrived and the next chunk starts there', async () => {
  const stub = {spaceFolder: () => spaceFolder, importUploaded: async () => ({added: ['x'], duplicates: [], failed: [], cancelled: false})}
  const local = new Uploads({dir: path.join(root, 'local-uploads'), host: stub})
  const {id} = await local.create({personId: 'a', role: 'owner'}, {space: 'music', name: 'cut.wav', size: 1000})
  const body = new PassThrough()
  const sent = local.append({personId: 'a', role: 'owner'}, id, {start: 0, end: 999, total: 1000}, body)
  body.write(Buffer.alloc(300))
  await new Promise((resolve) => setTimeout(resolve, 50))
  body.destroy()
  await assert.rejects(sent)
  assert.equal(local.offset('a', id), 300)
  const rest = await local.append({personId: 'a', role: 'owner'}, id, {start: 300, end: 999, total: 1000}, PassThrough.from([Buffer.alloc(700)]))
  assert.deepEqual('done' in rest && rest.done.added, ['x'])
})

test('range, name and folder helpers', () => {
  assert.deepEqual(parseRange('bytes 0-99/200'), {start: 0, end: 99, total: 200})
  assert.equal(parseRange('bytes 100-99/200'), undefined)
  assert.equal(parseRange('bytes 0-200/200'), undefined)
  assert.equal(parseRange(undefined), undefined)
  assert.equal(safeName('a:b?.mp3'), 'a_b_.mp3')
  assert.equal(subfolderOf('A/../B/x.mp3'), path.join('A', '_', 'B'))
  assert.equal(subfolderOf('x.mp3'), '')
  assert.throws(() => subfolderOf('1/2/3/4/5/6/7/8/9/x.mp3'))
})
