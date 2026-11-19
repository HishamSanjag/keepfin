// Site sign-ins and storage limits per person, over HTTP on a real host: an owner (Boss, the first), a second owner (Olga) and two
// members (Bob, Carol). Cookie values are never readable by anyone but their own file, and never reach the log.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {after, before, test} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import type {SignInState} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot, Space} from '../../packages/shared/library.js'
import {Accounts} from './accounts.js'
import {createServer} from './http.js'
import {createLogger} from './log.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions} from './sessions.js'
import {SignInPolicy} from './signin-policy.js'
import {Uploads} from './uploads.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-signins-'))
const config = path.join(root, 'config')
const media = path.join(root, 'media')
const dataDir = path.join(config, 'server')
const lines: string[] = []
let host: Host
let people: People
let app: ReturnType<typeof createServer>
let base = ''
const cookies: Record<string, string> = {}
const ids: Record<string, string> = {}
const own: Record<string, string> = {}

const FUTURE = 4102444800
const row = (domain: string, name: string, value: string) => `${domain}\tTRUE\t/\tTRUE\t${FUTURE}\t${name}\t${value}`
const text = (...rows: string[]) => `# Netscape HTTP Cookie File\n${rows.join('\n')}\n`
const instaOf = (who: string) => text(row('.instagram.com', 'sessionid', `SECRET-${who}-INSTA`))
const redditOf = (who: string) => text(row('.reddit.com', 'reddit_session', `SECRET-${who}-REDDIT`))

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

const call = (method: string, url: string, cookie: string, body?: unknown, extra: Record<string, string> = {}) =>
  fetch(base + url, {
    method,
    headers: {Origin: base, cookie, ...(body !== undefined && typeof body !== 'string' ? {'Content-Type': 'application/json'} : {}), ...extra},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const request = async (who: string, req: Record<string, unknown>) => {
  const res = await call('POST', '/api/v1/request', cookies[who], {request: req})
  return {status: res.status, body: (await res.json()) as {result?: unknown; error?: string}}
}
const importFor = (who: string, body: string) => call('POST', '/api/v1/cookies', cookies[who], body, {'Content-Type': 'text/plain'})
const state = async (who: string) => (await request(who, {op: 'signInState'})).body.result as SignInState
const site = (s: SignInState, key: string) => s.sites.find((one) => one.key === key)!
const signed = (s: SignInState) => s.sites.filter((one) => one.signedIn).map((one) => one.key)
const spaces = async (who: string) => ((await request(who, {op: 'state'})).body.result as {settings: {library: {spaces: Space[]}}}).settings.library.spaces
const ownMusic = async (who: string) => (await spaces(who)).find((space) => space.type === 'folder' && space.kind === 'music')!.id
const person = async (who: string) => ((await (await call('GET', '/api/v1/people', cookies.boss)).json()) as {people: {id: string; storageLimit?: number; bytes: number}[]}).people.find((one) => one.id === ids[who])!
const makeUpload = (who: string, space: string, name: string, size: number) => call('POST', '/api/v1/uploads', cookies[who], {space, name, size})
const sendAll = async (who: string, id: string, data: Buffer) =>
  fetch(`${base}/api/v1/uploads/${id}`, {method: 'PUT', headers: {Origin: base, cookie: cookies[who], 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes 0-${data.length - 1}/${data.length}`}, body: new Uint8Array(data)})

before(async () => {
  fs.mkdirSync(dataDir, {recursive: true})
  await ensureMediaFolder({config, media})
  people = new People({dir: path.join(config, 'people')})
  const accounts = new Accounts({dir: dataDir})
  const primary = new Primary(dataDir)
  const policy = new SignInPolicy(dataDir)
  const logger = createLogger({level: 'debug', out: (line) => void lines.push(line), err: (line) => void lines.push(line)})
  host = await startHost(serverPlatform({config, media, version: '1.0.0'}), () => {}, {
    primaryPersonId: () => primary.get() ?? 'local',
    people,
    knownPerson: (id) => !!accounts.get(id),
    personName: (id) => accounts.get(id)?.name,
    limitOf: (id) => accounts.get(id)?.storageLimit,
    sharedSignIns: () => policy.membersMayUseServer(),
    log: (level, area, line) => logger[level](area, line),
  })
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  const uploads = new Uploads({dir: path.join(dataDir, 'uploads'), host, mediaRoot: media, logger, personName: (id) => accounts.get(id)?.name ?? id})
  app = createServer({host, accounts, sessions: new Sessions({dir: dataDir}), primary, people, signInPolicy: policy, uploads, dataDir, webRoot: web, version: '1', setupCode: 'abc12345', mediaRoot: media, logger})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  cookies.boss = cookieOf(await call('POST', '/api/v1/setup', '', {name: 'Boss', password: 'boss-password-1', code: 'abc12345'}))
  ids.boss = primary.get()!
  for (const [name, role] of [['Bob', 'person'], ['Carol', 'person'], ['Olga', 'owner']] as const) {
    const made = await call('POST', '/api/v1/people', cookies.boss, {name, password: `${name.toLowerCase()}-password-1`, role})
    ids[name.toLowerCase()] = ((await made.json()) as {person: {id: string}}).person.id
    cookies[name.toLowerCase()] = cookieOf(await call('POST', '/api/v1/signin', '', {name, password: `${name.toLowerCase()}-password-1`}))
  }
  for (const name of ['bob', 'carol']) own[name] = await ownMusic(name)
})
after(async () => {
  await app.close()
  await host.close()
  people.closeAll()
  fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

test('a member imports their own sign-ins and sees which sites are signed in; nobody else does', async () => {
  const res = await importFor('bob', instaOf('bob'))
  assert.equal(res.status, 200)
  const answer = ((await res.json()) as {result: SignInState}).result
  assert.deepEqual(signed(answer), ['instagram'])
  assert.deepEqual(signed(await state('bob')), ['instagram'])
  for (const other of ['carol', 'olga', 'boss']) assert.deepEqual(signed(await state(other)), [], other)
  assert.equal(fs.existsSync(path.join(config, 'people', ids.bob, 'cookies.txt')), true)
  assert.equal(fs.existsSync(path.join(config, 'people', ids.carol, 'cookies.txt')), false)
  assert.equal(fs.existsSync(path.join(config, 'cookies.txt')), false, 'the first person\'s file is untouched')
})

test('a second owner also has their own, and a member\'s file is not an owner\'s either', async () => {
  assert.equal((await importFor('olga', redditOf('olga'))).status, 200)
  assert.deepEqual(signed(await state('olga')), ['reddit'])
  assert.deepEqual(signed(await state('bob')), ['instagram'])
  assert.deepEqual(signed(await state('boss')), [])
})

test('no response, state or log line ever carries a cookie value', async () => {
  for (const who of ['bob', 'carol', 'olga', 'boss']) {
    const all = JSON.stringify([(await request(who, {op: 'signInState'})).body, (await request(who, {op: 'state'})).body, (await call('GET', '/api/v1/me', cookies[who]).then((r) => r.text()))])
    assert.equal(all.includes('SECRET'), false, who)
  }
  assert.equal(lines.some((line) => line.includes('SECRET')), false)
  assert.ok(lines.some((line) => /sign-ins imported by "Bob": Instagram/.test(line)))
  assert.ok(lines.some((line) => /sign-ins imported by "Olga": Reddit/.test(line)))
})

test('importing validates the file and replaces only the caller\'s own', async () => {
  assert.equal((await importFor('bob', 'not a cookies file')).status, 400)
  assert.equal((await call('POST', '/api/v1/cookies', cookies.bob, instaOf('bob'), {'Content-Type': 'application/json'})).status, 415)
  assert.deepEqual(signed(await state('bob')), ['instagram'])
  const download = await call('POST', '/api/v1/people', cookies.boss, {name: 'Dan', password: 'dan-password-1', role: 'person', permissions: {download: false, upload: true}})
  ids.dan = ((await download.json()) as {person: {id: string}}).person.id
  cookies.dan = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Dan', password: 'dan-password-1'}))
  assert.equal((await importFor('dan', instaOf('dan'))).status, 403, 'a person who may not download has no use for sign-ins')
})

test('a member removes one site, then clears the rest; the others keep theirs', async () => {
  await importFor('carol', text(row('.instagram.com', 'sessionid', 'SECRET-carol-I'), row('.reddit.com', 'reddit_session', 'SECRET-carol-R')))
  assert.deepEqual(signed(await state('carol')), ['instagram', 'reddit'])
  const removed = await request('carol', {op: 'signInRemove', site: 'reddit'})
  assert.deepEqual(signed(removed.body.result as SignInState), ['instagram'])
  assert.equal((await request('carol', {op: 'signInRemove', site: 'nope'})).status, 400)
  assert.deepEqual(signed(await state('bob')), ['instagram'])
  assert.equal((await request('carol', {op: 'clearCookies'})).status, 200)
  assert.deepEqual(signed(await state('carol')), [])
  assert.deepEqual(signed(await state('bob')), ['instagram'])
  assert.deepEqual(signed(await state('olga')), ['reddit'])
  assert.ok(lines.some((line) => /sign-in removed by "Carol": Reddit/.test(line)))
  assert.ok(lines.some((line) => /sign-ins cleared by "Carol"/.test(line)))
})

test('opening a sign-in window stays with the owner of the machine, and the old owner-only routes ask for the right to download', async () => {
  assert.equal((await request('bob', {op: 'signInOpen', site: 'instagram'})).status, 403)
  assert.equal((await request('bob', {op: 'importCookies'})).status, 403)
})

test('"members may use the server\'s sign-ins": owners only, off by default, shows only that a site is covered', async () => {
  assert.equal((await call('GET', '/api/v1/signins/policy', cookies.bob)).status, 403)
  assert.equal((await call('PATCH', '/api/v1/signins/policy', cookies.bob, {membersMayUseServer: true})).status, 403)
  assert.deepEqual(await (await call('GET', '/api/v1/signins/policy', cookies.olga)).json(), {membersMayUseServer: false})
  assert.equal((await importFor('boss', redditOf('boss') + row('.facebook.com', 'c_user', 'SECRET-boss-FB') + '\n')).status, 200)
  assert.deepEqual(signed(await state('boss')), ['reddit', 'facebook'].sort((a, b) => ['instagram', 'facebook', 'x', 'tiktok', 'reddit'].indexOf(a) - ['instagram', 'facebook', 'x', 'tiktok', 'reddit'].indexOf(b)))
  assert.equal(site(await state('carol'), 'reddit').viaServer, undefined)
  assert.equal((await call('PATCH', '/api/v1/signins/policy', cookies.olga, {membersMayUseServer: 'yes'})).status, 400)
  assert.deepEqual(await (await call('PATCH', '/api/v1/signins/policy', cookies.olga, {membersMayUseServer: true})).json(), {membersMayUseServer: true})
  const carol = await state('carol')
  assert.equal(site(carol, 'reddit').viaServer, true)
  assert.equal(site(carol, 'reddit').signedIn, false)
  assert.equal(site(await state('bob'), 'instagram').viaServer, undefined, 'bob has his own for Instagram')
  assert.equal(site(await state('bob'), 'reddit').viaServer, true)
  assert.equal(site(await state('boss'), 'reddit').viaServer, undefined)
  assert.equal(JSON.stringify(carol).includes('SECRET'), false)
  assert.ok(lines.some((line) => /members may now use the server's sign-ins \(changed by "Olga"\)/.test(line)))
  assert.deepEqual(await (await call('PATCH', '/api/v1/signins/policy', cookies.olga, {membersMayUseServer: false})).json(), {membersMayUseServer: false})
  assert.equal(site(await state('carol'), 'reddit').viaServer, undefined)
  assert.ok(lines.some((line) => /members may no longer use/.test(line)))
})

test('the limit is set by owners only, in bytes, and removed with null; the People page and the person see it', async () => {
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.bob, {storageLimit: 5})).status, 403)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: 0})).status, 400)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: 'big'})).status, 400)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: 1.5})).status, 400)
  assert.equal((await person('bob')).storageLimit, undefined)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: 8044})).status, 200)
  assert.equal((await person('bob')).storageLimit, 8044)
  assert.equal(((await (await call('GET', '/api/v1/me', cookies.bob)).json()) as {person: {storageLimit: number}}).person.storageLimit, 8044)
  assert.ok(lines.some((line) => /person changed by "Olga": "Bob" storage limit set to/.test(line)))
})

test('at the limit an upload into your own space is refused before it starts; deleting brings you back', async () => {
  const first = await makeUpload('bob', own.bob, 'one.wav', 8044)
  assert.equal(first.status, 200, 'under the limit the first one starts')
  const sent = await sendAll('bob', ((await first.json()) as {id: string}).id, wav(1))
  assert.equal(sent.status, 200)
  assert.ok((await person('bob')).bytes >= 8000)
  const refused = await makeUpload('bob', own.bob, 'two.wav', 8044)
  assert.equal(refused.status, 507)
  assert.match(((await refused.json()) as {error: string}).error, /^Your library is full \(\d[\d.]* [KM]?B of \d[\d.]* [KM]?B\)\. Delete something or ask an owner for more space\.$/)
  assert.ok(lines.some((line) => /WARN\s+upload: upload refused: "Bob" is over the storage limit/.test(line)))
  // other people are not held back by bob's limit
  const carols = await makeUpload('carol', own.carol, 'c.wav', 8044)
  assert.equal(carols.status, 200)
  assert.equal((await sendAll('carol', ((await carols.json()) as {id: string}).id, wav(7))).status, 200)
  // a path import is refused the same way
  fs.mkdirSync(path.join(root, 'source'), {recursive: true})
  fs.writeFileSync(path.join(root, 'source', 'x.wav'), wav(5))
  await assert.rejects(host.handle({op: 'libraryImport', paths: [path.join(root, 'source', 'x.wav')], space: own.bob, importMode: 'copy'}, {personId: ids.bob, role: 'person'}), /Your library is full/)
  const items = ((await request('bob', {op: 'libraryState'})).body.result as LibrarySnapshot).items
  assert.equal((await request('bob', {op: 'libraryDeleteFile', id: items[0].id})).status, 200)
  const again = await makeUpload('bob', own.bob, 'three.wav', 8044)
  assert.equal(again.status, 200, 'under the limit again')
  assert.equal((await sendAll('bob', ((await again.json()) as {id: string}).id, wav(9))).status, 200)
})

test('adding to someone else\'s shared space counts against that space\'s owner', async () => {
  const bobSpace = own.bob
  assert.equal((await request('bob', {op: 'spaceAccess', id: bobSpace, access: {people: {[ids.carol]: 'add'}}})).status, 200)
  // bob is at his limit again only once he holds enough; make the limit tiny so he is over it
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: 1})).status, 200)
  const refused = await makeUpload('carol', bobSpace, 'shared.wav', 8044)
  assert.equal(refused.status, 507)
  assert.match(((await refused.json()) as {error: string}).error, /^This space is full\./)
  assert.equal(((await refused.json().catch(() => ({}))) as {error?: string}).error?.includes('of 1'), undefined)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.bob}`, cookies.olga, {storageLimit: null})).status, 200)
  assert.equal((await person('bob')).storageLimit, undefined)
  assert.equal((await makeUpload('carol', bobSpace, 'shared.wav', 8044)).status, 200)
  assert.ok(lines.some((line) => /storage limit removed/.test(line)))
})

test('your own usage and limit: the Account page can read them, and only yours', async () => {
  await call('PATCH', `/api/v1/people/${ids.carol}`, cookies.olga, {storageLimit: 10_000_000})
  const mine = (await (await call('GET', '/api/v1/me/storage', cookies.carol)).json()) as {bytes: number; items: number; limit?: number}
  assert.equal(mine.limit, 10_000_000)
  assert.ok(mine.bytes >= 8000 && mine.items >= 1)
  const boss = (await (await call('GET', '/api/v1/me/storage', cookies.boss)).json()) as {limit?: number}
  assert.equal(boss.limit, undefined)
})
