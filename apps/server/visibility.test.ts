// Everyone's own library over HTTP on a real host: three people (a member Bob, a member Carol, an owner Olga who is not the first one)
// beside the first owner. A hidden thing answers exactly like an unknown one; each sharing level allows exactly its operations.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {after, before, test} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import {NOT_ALLOWED} from '../../packages/engine/library/guard.js'
import type {PushEvent, Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot, Space} from '../../packages/shared/library.js'
import {Accounts} from './accounts.js'
import {createServer} from './http.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions} from './sessions.js'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-vis-'))
const config = path.join(root, 'config')
// the real path: a Mac's temporary folder is a link
const media = path.join(fs.realpathSync(root), 'media')
const dataDir = path.join(config, 'server')
const pushed: {event: PushEvent; to?: string}[] = []
const audit: string[] = []
let host: Host
let people: People
let app: ReturnType<typeof createServer>
let base = ''
const cookies: Record<string, string> = {}
const ids: Record<string, string> = {}
const songs: Record<string, string> = {}
const own: Record<string, string> = {}
const caller = (name: string) => ({personId: ids[name], role: name === 'boss' || name === 'olga' ? ('owner' as const) : ('person' as const)})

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
  fetch(base + url, {method, headers: {Origin: base, cookie, ...(body !== undefined ? {'Content-Type': 'application/json'} : {})}, body: body === undefined ? undefined : JSON.stringify(body)})
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const request = async (who: string, req: Record<string, unknown>) => {
  const res = await call('POST', '/api/v1/request', cookies[who], {request: req})
  return {status: res.status, body: (await res.json()) as {result?: unknown; error?: string}}
}
const mediaOf = (who: string, url: string) => fetch(base + url, {headers: {cookie: cookies[who]}})
/** What a response shows a client: status, type and body, so two answers can be compared. */
const shape = async (res: Response) => ({status: res.status, type: res.headers.get('content-type'), body: res.status === 200 ? '(bytes)' : await res.text()})
const library = async (who: string) => ((await request(who, {op: 'libraryState'})).body.result as LibrarySnapshot).items
const spaces = async (who: string): Promise<Space[]> => ((await request(who, {op: 'state'})).body.result as Snapshot).settings.library.spaces
const titles = async (who: string) => (await library(who)).map((item) => item.title).sort()
const share = (who: string, space: string, access: unknown) => request(who, {op: 'spaceAccess', id: space, access})
const upload = (who: string, space: string, name: string, fill: number) => {
  const file = path.join(root, 'source', name)
  fs.writeFileSync(file, wav(fill))
  return host.importUploaded(space, file, '', caller(who))
}
const GONE = 'aaaaaaaaaaaaaaaaaaaa'

before(async () => {
  fs.mkdirSync(dataDir, {recursive: true})
  fs.mkdirSync(path.join(root, 'source'))
  await ensureMediaFolder({config, media})
  people = new People({dir: path.join(config, 'people')})
  const accounts = new Accounts({dir: dataDir})
  const primary = new Primary(dataDir)
  host = await startHost(serverPlatform({config, media, version: '1.0.0'}), (event, to) => void pushed.push({event, to}), {
    primaryPersonId: () => primary.get() ?? 'local',
    people,
    knownPerson: (id) => !!accounts.get(id),
    personName: (id) => accounts.get(id)?.name,
    audit: (line) => void audit.push(line),
  })
  const web = path.join(root, 'web')
  fs.mkdirSync(web)
  fs.writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  app = createServer({host, accounts, sessions: new Sessions({dir: dataDir}), primary, people, dataDir, webRoot: web, version: '1', setupCode: 'abc12345', mediaRoot: media})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  cookies.boss = cookieOf(await call('POST', '/api/v1/setup', '', {name: 'Boss', password: 'boss-password-1', code: 'abc12345'}))
  ids.boss = primary.get()!
  for (const [name, role] of [['Bob', 'person'], ['Carol', 'person'], ['Olga', 'owner']] as const) {
    const made = await call('POST', '/api/v1/people', cookies.boss, {name, password: `${name.toLowerCase()}-password-1`, role})
    ids[name.toLowerCase()] = ((await made.json()) as {person: {id: string}}).person.id
    cookies[name.toLowerCase()] = cookieOf(await call('POST', '/api/v1/signin', '', {name, password: `${name.toLowerCase()}-password-1`}))
  }
  for (const name of ['bob', 'carol', 'olga']) own[name] = (await spaces(name)).find((space) => space.type === 'folder' && space.kind === 'music')!.id
  fs.writeFileSync(path.join(root, 'source', 'boss.wav'), wav(1))
  const imported = (await host.handle({op: 'libraryImport', paths: [path.join(root, 'source', 'boss.wav')], space: 'music', importMode: 'copy'}, caller('boss'))) as {added: string[]}
  songs.boss = imported.added[0]
  songs.bob = (await upload('bob', own.bob, 'bob.wav', 2)).added[0]
  songs.carol = (await upload('carol', own.carol, 'carol.wav', 3)).added[0]
})
after(async () => {
  await app.close()
  await host.close()
  people.closeAll()
  fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

test('everyone starts with their own default spaces, empty, in a folder of their own; the first owner\'s are untouched', async () => {
  for (const name of ['bob', 'carol', 'olga']) {
    const mine = (await spaces(name)).filter((space) => space.type === 'folder')
    assert.deepEqual(mine.map((space) => space.name), ['Downloads', 'Music', 'Videos', 'Photos'], name)
    assert.ok(mine.every((space) => space.from === undefined && space.level === undefined), name)
    // a member is told only folder names; an owner of the server sees their own folders in full
    if (name !== 'olga') assert.ok(mine.every((space) => !space.folder.includes(path.sep)), 'server folders stay on the server')
    assert.equal(fs.existsSync(path.join(media, 'people', ids[name], 'Music')), true, name)
  }
  assert.equal(new Set([own.bob, own.carol, own.olga, 'music']).size, 4, 'space ids are unique across people')
  assert.deepEqual((await spaces('boss')).filter((space) => space.type === 'folder').map((space) => space.id), ['downloads', 'music', 'videos', 'photos'])
  assert.ok(audit.some((line) => line === 'default spaces created for "Bob"'))
  assert.equal(audit.filter((line) => line.includes('"Bob"')).length, 1, 'made once')
})

test('a person downloads into their own space by default, and an upload lands in the owner\'s folder', () => {
  const bobs = fs.readdirSync(path.join(media, 'people', ids.bob, 'Music'))
  assert.deepEqual(bobs, ['bob.wav'])
  assert.deepEqual(fs.readdirSync(path.join(media, 'Music')).filter((name) => name.endsWith('.wav')), ['boss.wav'])
})

test('each library is its own: no one reads another\'s, an owner of the server included', async () => {
  assert.deepEqual(await titles('boss'), ['boss'])
  assert.deepEqual(await titles('bob'), ['bob'])
  assert.deepEqual(await titles('carol'), ['carol'])
  assert.deepEqual(await titles('olga'), [])
})

test('the media routes answer a hidden id exactly like an unknown id, for every person', async () => {
  const cases: [string, string][] = [['bob', 'boss'], ['bob', 'carol'], ['olga', 'boss'], ['olga', 'bob'], ['boss', 'bob'], ['carol', 'bob']]
  for (const [viewer, whose] of cases) {
    const id = songs[whose]
    for (const url of [`/media/v1/item/${id}`, `/media/v1/art/${id}`, `/media/v1/prepared/${id}`, `/media/v1/video/${id}`, `/media/v1/sub/${id}/0`, `/media/v1/hls/${id}/original/index.m3u8`, `/media/v1/item/${id}?download=1`]) {
      const hidden = await shape(await mediaOf(viewer, url))
      assert.equal(hidden.status, 404, `${viewer} ${url}`)
      assert.deepEqual(hidden, await shape(await mediaOf(viewer, url.replace(id, GONE))), `${viewer} ${url}`)
    }
  }
  for (const who of ['boss', 'bob', 'carol']) assert.equal((await mediaOf(who, `/media/v1/item/${songs[who]}`)).status, 200, who)
  assert.equal((await mediaOf('bob', `/media/v1/item/${songs.bob}?download=1`)).headers.get('content-disposition')?.includes('bob.wav'), true)
})

test('an operation on a hidden id fails exactly like one on an unknown id', async () => {
  for (const who of ['bob', 'olga']) {
    for (const op of ['libraryDetails', 'libraryOpen', 'libraryPrepare', 'libraryRename', 'libraryEditInfo', 'libraryLyrics', 'libraryDeleteFile']) {
      const hidden = await request(who, {op, id: songs.boss})
      assert.deepEqual(hidden, await request(who, {op, id: GONE}), `${who} ${op}`)
    }
    const favorite = (id: string) => request(who, {op: 'libraryFavorite', ids: [id], favorite: true})
    assert.deepEqual(await favorite(songs.boss), await favorite(GONE))
    const move = (id: string) => request(who, {op: 'libraryMove', ids: [id], space: own[who]})
    assert.deepEqual(await move(songs.boss), await move(GONE))
  }
  assert.equal(fs.existsSync(path.join(media, 'Music', 'boss.wav')), true)
})

test('a space id cannot be probed: hidden and unknown ids behave the same, and a hidden space is not touched', async () => {
  const same = async (op: string, extra: Record<string, unknown> = {}) => assert.deepEqual(await request('olga', {op, id: 'music', ...extra}), await request('olga', {op, id: 'no-such-space', ...extra}), op)
  await same('spaceDelete')
  await same('spaceAccess', {access: {everyone: 'view'}})
  for (const op of ['libraryImport', 'libraryMove', 'enqueue', 'libraryMatch']) {
    const into = (space: string) => request('olga', {op, ids: [], space, urls: [], url: 'https://example.com/a'})
    assert.deepEqual(await into('music'), await into('no-such-space'), op)
  }
  // saving with the id of a hidden space makes a new space of their own (like an unknown id) and leaves the hidden one alone
  const before = (await spaces('boss')).find((space) => space.id === 'music')!
  const saved = (id: string) => request('olga', {op: 'spaceSave', spaceDef: {id, name: 'Probe', kind: 'mixed', layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', folder: path.join(media, 'anything')}})
  const hiddenId = (await saved('music')).body.result as Snapshot
  const unknownId = (await saved('not-a-space')).body.result as Snapshot
  const probed = hiddenId.settings.library.spaces.filter((space) => space.name === 'Probe')
  assert.equal(probed.length, 1)
  assert.equal(unknownId.settings.library.spaces.filter((space) => space.name === 'Probe').length, 2)
  assert.notEqual(probed[0].id, 'music')
  assert.deepEqual((await spaces('boss')).find((space) => space.id === 'music'), before)
  assert.ok(probed[0].folder.startsWith(path.join(fs.realpathSync(media), 'people', ids.olga)), 'its folder was chosen by the server, inside their own folder')
  await request('olga', {op: 'spaceDelete', id: probed[0].id})
  for (const space of unknownId.settings.library.spaces.filter((one) => one.name === 'Probe')) await request('olga', {op: 'spaceDelete', id: space.id})
})

test('only a space\'s owner changes it or its sharing; a space shared with you says so in words', async () => {
  assert.equal((await share('carol', own.bob, {everyone: 'view'})).status, 400)
  assert.deepEqual(await share('carol', own.bob, {everyone: 'view'}), await share('carol', 'no-such-space', {everyone: 'view'}))
  assert.equal((await mediaOf('carol', `/media/v1/item/${songs.bob}`)).status, 404)
  assert.equal((await share('bob', own.bob, {everyone: 'view'})).status, 200)
  const refused = await share('carol', own.bob, {})
  assert.equal(refused.body.error, NOT_ALLOWED)
  const edit = await request('carol', {op: 'spaceSave', spaceDef: {id: own.bob, name: 'Taken', kind: 'music', layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', folder: path.join(media, 'x')}})
  assert.equal(edit.body.error, NOT_ALLOWED)
  assert.equal((await request('carol', {op: 'spaceDelete', id: own.bob})).body.error, NOT_ALLOWED)
  await share('bob', own.bob, {})
})

test('sharing needs real people, and the owner\'s own id changes nothing', async () => {
  assert.equal((await share('bob', own.bob, {people: {ghost: 'view'}})).status, 400)
  assert.equal((await share('bob', own.bob, {people: {x: 'edit'}})).status, 400)
  assert.equal((await share('bob', own.bob, {everyone: 'nonsense'})).status, 400)
  assert.equal((await share('bob', own.bob, {people: {[ids.bob]: 'manage'}})).status, 200)
  assert.deepEqual((await spaces('bob')).find((space) => space.id === own.bob)?.access, undefined)
})

test('View: see, play and save to the device; nothing else', async () => {
  pushed.length = 0
  assert.equal((await share('bob', own.bob, {people: {[ids.carol]: 'view'}})).status, 200)
  assert.deepEqual(await titles('carol'), ['bob', 'carol'])
  assert.equal((await mediaOf('carol', `/media/v1/item/${songs.bob}`)).status, 200)
  assert.equal((await mediaOf('carol', `/media/v1/item/${songs.bob}?download=1`)).status, 200)
  assert.equal((await mediaOf('olga', `/media/v1/item/${songs.bob}`)).status, 404)
  const shown = (await spaces('carol')).find((space) => space.id === own.bob)
  assert.equal(shown?.from, 'Bob')
  assert.equal(shown?.level, 'view')
  assert.equal(shown?.access, undefined)
  assert.deepEqual((await spaces('bob')).find((space) => space.id === own.bob)?.access, {people: {[ids.carol]: 'view'}})
  assert.ok(pushed.some((entry) => entry.event.type === 'library' && !entry.to), 'a fresh library is pushed')
  assert.equal((await request('carol', {op: 'libraryFavorite', ids: [songs.bob], favorite: true})).status, 200)
  assert.equal((await request('carol', {op: 'libraryPlayback', id: songs.bob, position: 1, finished: true})).status, 200)
  for (const req of [
    {op: 'libraryRename', id: songs.bob, text: 'new'},
    {op: 'libraryTag', ids: [songs.bob], tags: {add: ['x']}},
    {op: 'libraryEditInfo', id: songs.bob, info: {title: 'x'}},
    {op: 'libraryDeleteFile', ids: [songs.bob]},
    {op: 'libraryMove', ids: [songs.bob], space: own.carol},
    {op: 'libraryImport', space: own.bob, paths: undefined},
  ])
    assert.equal((await request('carol', req)).body.error, NOT_ALLOWED, req.op)
  assert.equal(host.spaceFolder(own.bob, caller('carol')), undefined, 'no upload into a space you may only view')
  await assert.rejects(upload('carol', own.bob, 'nope.wav', 9), /Choose a space/)
  assert.ok(fs.existsSync(path.join(media, 'people', ids.bob, 'Music', 'bob.wav')))
})

test('Add: also download, upload and import into it; still no renaming', async () => {
  await share('bob', own.bob, {people: {[ids.carol]: 'add'}})
  assert.ok(host.spaceFolder(own.bob, caller('carol')))
  const added = await upload('carol', own.bob, 'carol-gift.wav', 4)
  assert.equal(added.added.length, 1)
  assert.deepEqual(await titles('bob'), ['bob', 'carol-gift'])
  assert.equal((await request('carol', {op: 'libraryRename', id: songs.bob, text: 'new'})).body.error, NOT_ALLOWED)
  // copying what they see into the space is adding too, and leaves the original where it is
  const copied = await request('carol', {op: 'libraryAddFrom', ids: [songs.carol], space: own.bob, addMode: 'copy'})
  assert.equal(copied.status, 200)
  assert.ok((await titles('carol')).includes('carol'))
  // Add is not Manage: they cannot delete what they added
  const gift = (await library('carol')).find((item) => item.title === 'carol-gift')!
  assert.equal((await request('carol', {op: 'libraryDeleteFile', ids: [gift.id]})).body.error, NOT_ALLOWED)
  // enqueue into a space needs Add; View-only is refused (and a download with no space goes to their own)
  assert.equal((await request('carol', {op: 'enqueue', url: 'https://example.com/a', format: {type: 'audio'}, space: own.bob})).body.error, 'Inspect the link and choose a format first.')
})

test('Manage: also rename, edit, tag, move and delete what is in it, but never the space itself', async () => {
  await share('bob', own.bob, {people: {[ids.carol]: 'manage'}})
  const renamed = await request('carol', {op: 'libraryRename', id: songs.bob, text: 'bob renamed'})
  assert.equal(renamed.status, 200)
  assert.equal((await request('carol', {op: 'libraryTag', ids: [songs.bob], tags: {add: ['x']}})).status, 200)
  assert.ok((await titles('bob')).includes('bob renamed'))
  const gift = (await library('carol')).find((item) => item.title === 'carol-gift')!
  assert.equal((await request('carol', {op: 'libraryDeleteFile', ids: [gift.id]})).status, 200)
  // the trash shows it to those who could delete it, and to nobody else
  const trash = async (who: string) => ((await request(who, {op: 'libraryTrashList'})).body.result as {entries: {id: string; title: string}[]}).entries
  assert.deepEqual((await trash('carol')).map((entry) => entry.title), ['carol-gift'])
  assert.deepEqual((await trash('bob')).map((entry) => entry.title), ['carol-gift'])
  assert.deepEqual(await trash('olga'), [])
  assert.deepEqual(await trash('boss'), [])
  const entry = (await trash('bob'))[0]
  // a stranger restoring or erasing it gets what they would for a name that is not there
  for (const op of ['libraryTrashRestore', 'libraryTrashErase']) {
    const hidden = await request('olga', {op, ids: [entry.id]})
    assert.deepEqual(hidden, await request('olga', {op, ids: ['00000000-0000-0000-0000-000000000001']}), op)
  }
  assert.equal((await request('olga', {op: 'libraryTrashEmpty'})).status, 200)
  assert.equal((await trash('bob')).length, 1, 'someone else emptying the trash leaves it')
  assert.equal((await request('carol', {op: 'libraryTrashRestore', ids: [entry.id]})).status, 200)
  assert.deepEqual(await titles('bob'), ['bob renamed', 'carol', 'carol-gift'])
  assert.equal((await share('carol', own.bob, {})).body.error, NOT_ALLOWED)
  assert.equal((await request('carol', {op: 'spaceDelete', id: own.bob})).body.error, NOT_ALLOWED)
})

test('Everyone at a level, then unshared: the library and the media close again', async () => {
  await share('bob', own.bob, {everyone: 'view'})
  assert.ok((await titles('olga')).includes('bob renamed'))
  assert.equal((await mediaOf('olga', `/media/v1/item/${songs.bob}`)).status, 200)
  assert.equal((await mediaOf('boss', `/media/v1/item/${songs.bob}`)).status, 200)
  await share('bob', own.bob, {})
  assert.equal((await mediaOf('olga', `/media/v1/item/${songs.bob}`)).status, 404)
  assert.equal((await mediaOf('carol', `/media/v1/item/${songs.bob}`)).status, 404)
  assert.ok(audit.some((line) => line.startsWith('space "Music" shared by "Bob" with ')))
  assert.ok(audit.some((line) => line === 'space "Music" is no longer shared (by "Bob")'))
})

test('setting the same access again pushes nothing', async () => {
  await share('bob', own.bob, {})
  pushed.length = 0
  await share('bob', own.bob, {})
  assert.equal(pushed.length, 0)
})

test('a person reorders their own spaces; a list that is not exactly theirs is out of date', async () => {
  const mine = (await spaces('bob')).filter((space) => space.type !== 'smart' || space.id === 'favorites').map((space) => space.id)
  const reversed = [...mine].reverse()
  assert.equal((await request('bob', {op: 'spaceReorder', ids: reversed})).status, 200)
  assert.deepEqual((await spaces('bob')).map((space) => space.id), reversed)
  assert.match((await request('bob', {op: 'spaceReorder', ids: reversed.slice(1)})).body.error ?? '', /out of date/)
  assert.match((await request('bob', {op: 'spaceReorder', ids: [...reversed, 'music']})).body.error ?? '', /out of date/)
  assert.deepEqual((await spaces('boss')).filter((space) => space.type === 'folder').map((space) => space.id), ['downloads', 'music', 'videos', 'photos'])
})

test('a person changes their own spaces; settings cannot rewrite the list or reach the first owner\'s folder', async () => {
  const made = await request('bob', {op: 'spaceSave', spaceDef: {id: 'mine-1', name: 'Podcasts', kind: 'mixed', layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', folder: path.join(media, 'elsewhere')}})
  const podcasts = (made.body.result as Snapshot).settings.library.spaces.find((space) => space.name === 'Podcasts')!
  assert.equal(podcasts.folder, 'Podcasts')
  assert.equal(fs.existsSync(path.join(media, 'people', ids.bob, 'Podcasts')), true, 'the folder is inside their own')
  assert.equal(fs.existsSync(path.join(media, 'elsewhere')), false)
  const renamed = await request('bob', {op: 'spaceSave', spaceDef: {...podcasts, name: 'Shows', folder: path.join(media, 'elsewhere')}})
  assert.equal((renamed.body.result as Snapshot).settings.library.spaces.find((space) => space.id === podcasts.id)?.name, 'Shows')
  assert.equal((await request('bob', {op: 'spaceDelete', id: podcasts.id})).status, 200)
  for (const settings of [{library: {spaces: []}}, {outDir: '/etc'}]) assert.equal((await request('bob', {op: 'updateSettings', settings})).status, 400)
  assert.equal((await request('olga', {op: 'updateSettings', settings: {outDir: '/etc'}})).status, 400)
  assert.match((await request('olga', {op: 'updateSettings', settings: {library: {spaces: []}}})).body.error ?? '', /space editor/)
  assert.match((await request('boss', {op: 'updateSettings', settings: {library: {spaces: []}}})).body.error ?? '', /space editor/)
  assert.match((await request('olga', {op: 'updateSettings', settings: {library: {routes: {music: 'music', other: 'music'}}}})).body.error ?? '', /your spaces/)
})

test('a person\'s downloads have a space of their own to go to, never the first owner\'s', async () => {
  const routes = ((await request('bob', {op: 'state'})).body.result as Snapshot).settings.library.routes
  assert.deepEqual(routes, {music: own.bob, other: (await spaces('bob')).find((space) => space.name === 'Downloads')!.id, photo: (await spaces('bob')).find((space) => space.name === 'Photos')!.id})
  const bossRoutes = ((await request('boss', {op: 'state'})).body.result as Snapshot).settings.library.routes
  assert.deepEqual(bossRoutes, {music: 'music', other: 'downloads', video: 'videos', photo: 'photos'})
  // with no inspected link there is nothing to enqueue, so the answer is the same for everyone and names no one's space
  const text = (who: string) => request(who, {op: 'enqueue', url: 'https://example.com/a', format: {type: 'audio'}})
  assert.deepEqual(await text('bob'), await text('boss'))
})

test('the per-person switches: download and upload', async () => {
  assert.equal((await call('PATCH', `/api/v1/people/${ids.carol}`, cookies.boss, {permissions: {upload: false}})).status, 200)
  assert.equal((await request('carol', {op: 'libraryImport', space: own.carol, paths: undefined})).status, 403)
  assert.equal((await request('carol', {op: 'libraryRename', id: songs.carol, text: 'carol renamed'})).status, 200)
  assert.equal((await call('PATCH', `/api/v1/people/${ids.carol}`, cookies.boss, {permissions: {upload: true, download: false}})).status, 200)
  assert.equal((await request('carol', {op: 'enqueue', url: 'https://example.com/a', format: {type: 'audio'}})).status, 403)
  await call('PATCH', `/api/v1/people/${ids.carol}`, cookies.boss, {permissions: {download: true}})
})

test('the People page lists what each person holds', async () => {
  const listed = ((await (await call('GET', '/api/v1/people', cookies.boss)).json()) as {people: {id: string; items: number; bytes: number}[]}).people
  const held = (name: string) => listed.find((person) => person.id === ids[name])!
  assert.equal(held('boss').items, 1)
  assert.equal(held('bob').items, 3)
  assert.equal(held('olga').items, 0)
  assert.ok(held('bob').bytes > 8000)
})

test('removing someone who has items needs a choice; with none it just goes', async () => {
  const made = await call('POST', '/api/v1/people', cookies.boss, {name: 'Dan', password: 'dan-password-1', role: 'person'})
  const dan = ((await made.json()) as {person: {id: string}}).person.id
  ids.dan = dan
  cookies.dan = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Dan', password: 'dan-password-1'}))
  own.dan = (await spaces('dan')).find((space) => space.kind === 'music')!.id
  await upload('dan', own.dan, 'dan.wav', 7)
  const refused = await call('DELETE', `/api/v1/people/${dan}`, cookies.boss)
  assert.equal(refused.status, 409)
  const body = (await refused.json()) as {needsChoice: boolean; items: number}
  assert.equal(body.needsChoice, true)
  assert.equal(body.items, 1)
  assert.ok((await call('GET', '/api/v1/people', cookies.boss)).ok)
  assert.equal((await mediaOf('dan', '/media/v1/art/' + GONE)).status, 404, 'still signed in: nothing was removed')
  assert.equal((await call('DELETE', `/api/v1/people/${dan}?library=bogus`, cookies.boss)).status, 409)
  const nobody = await call('POST', '/api/v1/people', cookies.boss, {name: 'Eve', password: 'eve-password-1', role: 'person'})
  const eve = ((await nobody.json()) as {person: {id: string}}).person.id
  assert.equal((await call('DELETE', `/api/v1/people/${eve}`, cookies.boss)).status, 204)
  assert.equal(fs.existsSync(path.join(media, 'people', eve)), false)
  assert.equal((await spaces('boss')).some((space) => space.from !== undefined), false)
})

test('removing a person and moving their library gives their spaces to the one removing them; the files stay', async () => {
  const dan = ids.dan
  const file = path.join(media, 'people', dan, 'Music', 'dan.wav')
  assert.ok(fs.existsSync(file))
  assert.equal((await call('DELETE', `/api/v1/people/${dan}?library=move`, cookies.boss)).status, 204)
  assert.ok(fs.existsSync(file), 'files stay where they are')
  assert.ok((await titles('boss')).includes('dan'), 'the first owner now has them')
  const moved = (await spaces('boss')).find((space) => space.id === own.dan)!
  assert.equal(moved.from, undefined, 'it is theirs now')
  assert.equal(moved.access, undefined, 'shared with nobody')
  assert.ok(audit.some((line) => line === 'library of "Dan" moved to "Boss": 4 spaces, 1 items'))
  assert.equal((await mediaOf('dan', `/media/v1/art/${GONE}`)).status, 401)
})

test('removing a person and deleting their library takes their items, files and folders away', async () => {
  const made = await call('POST', '/api/v1/people', cookies.boss, {name: 'Fay', password: 'fay-password-1', role: 'person'})
  const fay = ((await made.json()) as {person: {id: string}}).person.id
  cookies.fay = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Fay', password: 'fay-password-1'}))
  ids.fay = fay
  const fayMusic = (await spaces('fay')).find((space) => space.kind === 'music')!.id
  const song = (await upload('fay', fayMusic, 'fay.wav', 8)).added[0]
  assert.ok((await titles('fay')).includes('fay'))
  await request('fay', {op: 'libraryDeleteFile', ids: [(await upload('fay', fayMusic, 'fay2.wav', 9)).added[0]]})
  assert.equal((await call('DELETE', `/api/v1/people/${fay}?library=delete`, cookies.boss)).status, 204)
  assert.equal(fs.existsSync(path.join(media, 'people', fay)), false)
  assert.ok(!(await titles('boss')).includes('fay'))
  assert.equal((await spaces('boss')).some((space) => space.id === fayMusic), false)
  assert.equal((await host.handle({op: 'libraryState'}, caller('boss')) as LibrarySnapshot).items.some((item) => item.id === song), false)
  const trash = ((await request('boss', {op: 'libraryTrashList'})).body.result as {entries: {title: string}[]}).entries
  assert.equal(trash.some((entry) => entry.title.startsWith('fay')), false, 'their trash went too')
  assert.ok(audit.some((line) => line.startsWith('library of "Fay" deleted: ')))
})

test('the first owner cannot be removed, and only an owner removes anyone', async () => {
  assert.equal((await call('DELETE', `/api/v1/people/${ids.boss}?library=delete`, cookies.olga)).status, 400)
  assert.equal((await call('DELETE', `/api/v1/people/${ids.carol}?library=delete`, cookies.bob)).status, 403)
  assert.deepEqual(await titles('carol'), ['carol renamed'])
})

test('a person chooses which of their own spaces take their downloads, and no one else\'s', async () => {
  const downloads = (await spaces('carol')).find((space) => space.name === 'Downloads')!.id
  assert.equal((await request('carol', {op: 'updateSettings', settings: {library: {routes: {music: downloads, other: downloads}}}})).status, 200)
  const routes = ((await request('carol', {op: 'state'})).body.result as Snapshot).settings.library.routes
  assert.deepEqual(routes, {music: downloads, other: downloads, photo: (await spaces('carol')).find((space) => space.name === 'Photos')!.id})
  assert.match((await request('carol', {op: 'updateSettings', settings: {library: {routes: {music: 'music', other: downloads}}}})).body.error ?? '', /your spaces/)
  assert.match((await request('carol', {op: 'updateSettings', settings: {library: {routes: {music: own.bob, other: downloads}}}})).body.error ?? '', /your spaces/)
  const first = ((await request('boss', {op: 'state'})).body.result as Snapshot).settings.library.routes
  assert.deepEqual(first, {music: 'music', other: 'downloads', video: 'videos', photo: 'photos'})
})
