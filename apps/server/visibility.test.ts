// Who sees what over HTTP on a real host: a hidden item is a 404 exactly like an unknown one, and sharing a space opens it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {after, before, test} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import type {PushEvent} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {Accounts} from './accounts.js'
import {createServer} from './http.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions} from './sessions.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-vis-'))
const config = path.join(root, 'config')
const media = path.join(root, 'media')
const dataDir = path.join(config, 'server')
const pushed: {event: PushEvent; to?: string}[] = []
let host: Host
let people: People
let app: ReturnType<typeof createServer>
let base = ''
let boss = ''
let bob = ''
let bobId = ''
let carol = ''
let songId = ''
let uploadedId = ''
const owner = {personId: '', role: 'owner' as const}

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

const call = (method: string, url: string, cookie: string, body?: unknown) =>
  fetch(base + url, {
    method,
    headers: {Origin: base, cookie, ...(body !== undefined ? {'Content-Type': 'application/json'} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const request = async (cookie: string, req: Record<string, unknown>) => {
  const res = await call('POST', '/api/v1/request', cookie, {request: req})
  return {status: res.status, body: (await res.json()) as {result?: unknown; error?: string}}
}
const media$ = (cookie: string, url: string) => fetch(base + url, {headers: {cookie}})
/** What a response shows a client: status, type and body, so two answers can be compared. */
const shape = async (res: Response) => ({status: res.status, type: res.headers.get('content-type'), body: res.status === 200 ? '(bytes)' : await res.text()})
const library = async (cookie: string) => ((await request(cookie, {op: 'libraryState'})).body.result as LibrarySnapshot).items

before(async () => {
  fs.mkdirSync(dataDir, {recursive: true})
  await ensureMediaFolder({config, media})
  people = new People({dir: path.join(config, 'people')})
  const accounts = new Accounts({dir: dataDir})
  const primary = new Primary(dataDir)
  host = await startHost(serverPlatform({config, media, version: '1.0.0'}), (event, to) => void pushed.push({event, to}), {primaryPersonId: () => primary.get() ?? 'local', people})
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  app = createServer({host, accounts, sessions: new Sessions({dir: dataDir}), primary, people, dataDir, webRoot: web, version: '1', setupCode: 'abc12345', mediaRoot: media})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  boss = cookieOf(await call('POST', '/api/v1/setup', '', {name: 'Boss', password: 'boss-password-1', code: 'abc12345'}))
  owner.personId = primary.get()!
  const made = await call('POST', '/api/v1/people', boss, {name: 'Bob', password: 'bob-password-1', role: 'person', permissions: {addFiles: true}})
  bobId = ((await made.json()) as {person: {id: string}}).person.id
  await call('POST', '/api/v1/people', boss, {name: 'Carol', password: 'carol-password-1', role: 'person', permissions: {}})
  bob = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Bob', password: 'bob-password-1'}))
  carol = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Carol', password: 'carol-password-1'}))
  const source = path.join(root, 'source')
  fs.mkdirSync(source)
  fs.writeFileSync(path.join(source, 'owner.wav'), wav(1))
  const imported = (await host.handle({op: 'libraryImport', paths: [path.join(source, 'owner.wav')], space: 'music', importMode: 'copy'}, owner)) as {added: string[]}
  songId = imported.added[0]
  // Bob uploads a song of his own into the same (owner-only) space
  fs.writeFileSync(path.join(source, 'bob.wav'), wav(2))
  const uploaded = await host.importUploaded('music', path.join(source, 'bob.wav'), '', {personId: bobId, role: 'person'})
  uploadedId = uploaded.added[0]
})
after(async () => {
  await app.close()
  await host.close()
  people.closeAll()
  fs.rmSync(root, {recursive: true, force: true})
})

test('a person sees what they added, not what the owner added to a private space', async () => {
  assert.deepEqual((await library(bob)).map((item) => item.id), [uploadedId])
  assert.deepEqual((await library(carol)).map((item) => item.id), [])
  assert.deepEqual((await library(boss)).map((item) => item.id).sort(), [songId, uploadedId].sort())
})

test('the media routes answer a hidden id exactly like an unknown id', async () => {
  for (const url of [`/media/v1/item/${songId}`, `/media/v1/art/${songId}`, `/media/v1/prepared/${songId}`, `/media/v1/video/${songId}`, `/media/v1/sub/${songId}/0`, `/media/v1/hls/${songId}/original/index.m3u8`]) {
    const unknown = url.replace(songId, 'aaaaaaaaaaaaaaaaaaaa')
    const hidden = await shape(await media$(bob, url))
    assert.equal(hidden.status, 404, url)
    assert.deepEqual(hidden, await shape(await media$(bob, unknown)), url)
  }
  assert.equal((await media$(boss, `/media/v1/item/${songId}`)).status, 200)
  assert.equal((await media$(bob, `/media/v1/item/${uploadedId}`)).status, 200)
  assert.equal((await media$(carol, `/media/v1/item/${uploadedId}`)).status, 404)
})

test('"download to this device" of a hidden item is a 404 too', async () => {
  const res = await media$(bob, `/media/v1/item/${songId}?download=1`)
  assert.equal(res.status, 404)
  assert.equal(res.headers.get('content-disposition'), null)
})

test('an operation on a hidden id fails exactly like one on an unknown id', async () => {
  for (const op of ['libraryDetails', 'libraryOpen', 'libraryPrepare', 'libraryRename', 'libraryEditInfo']) {
    const hidden = await request(bob, {op, id: songId})
    const unknown = await request(bob, {op, id: 'aaaaaaaaaaaaaaaaaaaa'})
    assert.deepEqual(hidden, unknown, op)
  }
  const favorite = (id: string) => request(bob, {op: 'libraryFavorite', ids: [id], favorite: true})
  assert.deepEqual(await favorite(songId), await favorite('aaaaaaaaaaaaaaaaaaaa'))
  const move = async (id: string) => request(bob, {op: 'libraryMove', ids: [id], space: 'videos'})
  assert.equal((await move(songId)).status, (await move('aaaaaaaaaaaaaaaaaaaa')).status)
  assert.equal(fs.existsSync(path.join(media, 'Music', 'owner.wav')), true)
})

test('a person cannot change who sees a space', async () => {
  const refused = await request(bob, {op: 'spaceAccess', id: 'music', access: 'everyone'})
  assert.equal(refused.status, 403)
  assert.equal((await media$(bob, `/media/v1/item/${songId}`)).status, 404)
})

test('sharing a space opens its items, pushes a fresh library, and unsharing closes them again', async () => {
  pushed.length = 0
  const shared = await request(boss, {op: 'spaceAccess', id: 'music', access: 'everyone'})
  assert.equal(shared.status, 200)
  assert.equal((await media$(bob, `/media/v1/item/${songId}`)).status, 200)
  assert.deepEqual((await library(carol)).map((item) => item.id).sort(), [songId, uploadedId].sort())
  const resync = pushed.find((entry) => entry.event.type === 'library' && !entry.to)
  assert.ok(resync, 'a full library is pushed to everyone')
  const asBob = host.personalize(resync.event, {personId: bobId, role: 'person'}) as {library: LibrarySnapshot}
  assert.ok(asBob.library.items.some((item) => item.id === songId))
  assert.ok(pushed.some((entry) => entry.event.type === 'snapshot'), 'the spaces are pushed too')

  pushed.length = 0
  await request(boss, {op: 'spaceAccess', id: 'music', access: {people: [bobId]}})
  assert.equal((await media$(bob, `/media/v1/item/${songId}`)).status, 200)
  assert.equal((await media$(carol, `/media/v1/item/${songId}`)).status, 404)
  const next = pushed.find((entry) => entry.event.type === 'library')
  assert.ok(next)
  const asCarol = host.personalize(next.event, {personId: 'x-carol', role: 'person'}) as {library: LibrarySnapshot}
  assert.equal(asCarol.library.items.some((item) => item.id === songId), false)

  await request(boss, {op: 'spaceAccess', id: 'music', access: 'owners'})
  assert.equal((await media$(bob, `/media/v1/item/${songId}`)).status, 404)
})

test('setting the same access again pushes nothing, and a bad value is refused', async () => {
  pushed.length = 0
  await request(boss, {op: 'spaceAccess', id: 'music', access: 'owners'})
  assert.equal(pushed.length, 0)
  assert.equal((await request(boss, {op: 'spaceAccess', id: 'music', access: 'nobody'})).status, 400)
  assert.equal((await request(boss, {op: 'spaceAccess', id: 'no-such-space', access: 'everyone'})).status, 400)
})

test('the owner sees who each space is shared with; a person does not', async () => {
  await request(boss, {op: 'spaceAccess', id: 'videos', access: {people: [bobId]}})
  const spaces = async (cookie: string) => ((await request(cookie, {op: 'state'})).body.result as {settings: {library: {spaces: {id: string; access?: unknown}[]}}}).settings.library.spaces
  assert.deepEqual((await spaces(boss)).find((space) => space.id === 'videos')?.access, {people: [bobId]})
  assert.ok((await spaces(bob)).every((space) => !('access' in space)))
  assert.deepEqual((await spaces(carol)).filter((space) => !['smart'].includes((space as {type?: string}).type ?? '')).map((space) => space.id), [])
  await request(boss, {op: 'spaceAccess', id: 'videos', access: 'owners'})
})
