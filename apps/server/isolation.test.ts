// Two people on one real host: what one favorites, plays, queues and sets never shows up for the other, and the primary person sees what they always saw.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {after, before, test} from 'node:test'
import {WebSocket} from 'ws'
import {startHost, type Caller, type Host} from '../../packages/engine/host.js'
import type {LibraryDeltaPush, PushEvent, Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {Accounts} from './accounts.js'
import {createServer} from './http.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'
import {Primary} from './primary.js'
import {Sessions, sessionCookie} from './sessions.js'

const alice: Caller = {personId: 'alice', role: 'owner'}
const dora: Caller = {personId: 'dora', role: 'owner'}
const bob: Caller = {personId: 'bob', role: 'person'}
const carol: Caller = {personId: 'carol', role: 'person'}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-iso-'))
const config = path.join(root, 'config')
const media = path.join(root, 'media')
const pushed: {event: PushEvent; to?: string}[] = []
let host: Host
let people: People
let songs: string[] = []
/** Counts what the network stand-in is asked, so the shared cache can be checked. */
const asked = {channels: 0, releases: 0}
const artists = {
  resolveChannel: async () => (asked.channels++, 'UCabcdefghijklmnopqrstuv'),
  listReleases: async () => (asked.releases++, [{link: 'https://music.youtube.com/playlist?list=OLAK-1', title: 'First album', kind: 'album'}]),
}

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

const job = (id: string, extra: Record<string, unknown>) => ({
  id,
  url: `https://example.com/${id}`,
  title: id,
  label: 'Audio',
  format: {type: 'audio'},
  options: {},
  status: 'paused',
  createdAt: Date.now(),
  ...extra,
})

before(async () => {
  fs.mkdirSync(config, {recursive: true})
  await ensureMediaFolder({config, media})
  fs.writeFileSync(
    path.join(config, 'queue.json'),
    JSON.stringify({
      version: 2,
      jobs: [
        job('a1', {}),
        job('b1', {owner: 'bob'}),
        job('b2', {owner: 'bob', status: 'completed', file: path.join(media, 'Downloads', 'b2.mp3')}),
      ],
    }),
  )
  people = new People({dir: path.join(config, 'people')})
  host = await startHost(serverPlatform({config, media, version: '1.0.0'}), (event, to) => void pushed.push({event, to}), {primaryPersonId: 'alice', people, artistFetch: artists})
  const source = path.join(root, 'source')
  fs.mkdirSync(source)
  const files = ['one', 'two', 'three'].map((name, n) => {
    const file = path.join(source, `${name}.wav`)
    fs.writeFileSync(file, wav(100 + n))
    return file
  })
  const imported = (await host.handle({op: 'libraryImport', paths: files, space: 'music', importMode: 'copy'}, alice)) as {added: string[]}
  songs = imported.added
  // the songs live in the Music space; sharing it is what lets the people see them
  await host.handle({op: 'spaceAccess', id: 'music', access: {everyone: 'view'}}, alice)
})
after(async () => {
  await host.close()
  people.closeAll()
  fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

const library = async (caller: Caller) => (await host.handle({op: 'libraryState'}, caller)) as LibrarySnapshot
const state = async (caller: Caller) => (await host.handle({op: 'state'}, caller)) as Snapshot
const item = async (caller: Caller, id: string) => (await library(caller)).items.find((one) => one.id === id)!

test('the library holds the songs the tests use', () => {
  assert.equal(songs.length, 3)
})

test('favorites and plays are each person\'s own', async () => {
  await host.handle({op: 'libraryFavorite', ids: [songs[0]], favorite: true}, bob)
  await host.handle({op: 'libraryFavorite', ids: [songs[1]], favorite: true}, alice)
  assert.equal((await item(bob, songs[0])).favorite, true)
  assert.notEqual((await item(alice, songs[0])).favorite, true)
  assert.notEqual((await item(bob, songs[1])).favorite, true)
  assert.equal((await item(alice, songs[1])).favorite, true)
  await host.handle({op: 'libraryPlayback', id: songs[2], position: 3, finished: true}, bob)
  assert.equal((await item(bob, songs[2])).plays, 1)
  assert.equal((await item(alice, songs[2])).plays ?? 0, 0)
  assert.equal((await item(carol, songs[2])).plays ?? 0, 0)
})

test('a person\'s own change reaches only that person, as a delta that follows the shared stream', async () => {
  pushed.length = 0
  await host.handle({op: 'libraryFavorite', ids: [songs[2]], favorite: true}, bob)
  const mine = pushed.filter((entry) => entry.to === 'bob')
  assert.equal(mine.length, 1)
  const delta = mine[0].event as LibraryDeltaPush
  assert.equal(delta.type, 'libraryDelta')
  assert.equal(delta.base, delta.seq)
  assert.equal(delta.items?.[0].favorite, true)
  assert.equal(pushed.some((entry) => !entry.to && entry.event.type === 'libraryDelta' && entry.event.items?.some((one) => one.favorite && one.id === songs[2])), false)
})

test('playlists are each person\'s own', async () => {
  const made = (await host.handle({op: 'collectionSave', collection: {name: 'Bob mix', itemIds: [songs[0]]}}, bob)) as {id: string}
  await host.handle({op: 'collectionSave', collection: {name: 'Alice mix', itemIds: [songs[1]]}}, alice)
  const names = async (caller: Caller) => (await library(caller)).collections.filter((list) => list.kind === 'own').map((list) => list.name)
  assert.deepEqual(await names(bob), ['Bob mix'])
  assert.deepEqual(await names(alice), ['Alice mix'])
  assert.deepEqual(await names(carol), [])
  await assert.rejects(host.handle({op: 'collectionAdd', id: made.id, ids: [songs[1]]}, carol), /no longer exists/)
  pushed.length = 0
  await host.handle({op: 'collectionDelete', id: made.id}, bob)
  const delta = pushed.find((entry) => entry.to === 'bob')?.event as LibraryDeltaPush
  assert.deepEqual(delta.removedCollections, [made.id])
})

test('the queue shows a person only their own downloads; the primary person sees all', async () => {
  assert.deepEqual((await state(bob)).jobs.map((one) => one.id).sort(), ['b1', 'b2'])
  assert.deepEqual((await state(carol)).jobs, [])
  assert.deepEqual((await state(alice)).jobs.map((one) => one.id).sort(), ['a1', 'b1', 'b2'])
  assert.deepEqual((await state(dora)).jobs.map((one) => one.id).sort(), ['a1', 'b1', 'b2'])
})

test('a person cannot steer someone else\'s download', async () => {
  await assert.rejects(host.handle({op: 'cancel', id: 'a1'}, bob), /belongs to someone else/)
  await assert.rejects(host.handle({op: 'remove', id: 'a1'}, carol), /belongs to someone else/)
  await host.handle({op: 'cancel', id: 'b1'}, bob)
  assert.equal((await state(alice)).jobs.find((one) => one.id === 'b1')?.status, 'cancelled')
  assert.equal((await state(alice)).jobs.find((one) => one.id === 'a1')?.status, 'paused')
})

test('settings: a person keeps their own, only an owner changes the server\'s', async () => {
  const before = (await state(alice)).settings
  const changed = (await host.handle({op: 'updateSettings', settings: {startPage: 'library', musicVideos: true}}, bob)) as Snapshot
  assert.equal(changed.settings.startPage, 'library')
  assert.equal((await state(bob)).settings.musicVideos, true)
  assert.deepEqual((await state(alice)).settings.startPage, before.startPage)
  assert.equal((await state(carol)).settings.musicVideos, before.musicVideos)
  await assert.rejects(host.handle({op: 'updateSettings', settings: {startPage: 'downloads', lyrics: false}}, bob), /Only an owner can change this/)
  assert.equal((await state(bob)).settings.startPage, 'library')
  assert.equal((await state(alice)).settings.lyrics, before.lyrics)
  await host.handle({op: 'updateSettings', settings: {lyrics: false, startPage: 'last'}}, dora)
  assert.equal((await state(alice)).settings.lyrics, false)
  assert.equal((await state(dora)).settings.startPage, 'last')
  assert.equal((await state(alice)).settings.startPage, before.startPage)
})

test('server paths are hidden from people, not from owners', async () => {
  const mine = (await state(bob)).jobs.find((one) => one.id === 'b2')!
  assert.equal(mine.file, 'b2.mp3')
  const theirs = await state(bob)
  assert.equal(theirs.settings.outDir.includes(path.sep), false)
  assert.equal(theirs.settings.proxy, '')
  assert.ok(theirs.settings.library.spaces.every((space) => !/[\\/]/.test(space.folder)))
  assert.ok((await library(bob)).items.every((one) => !/[\\/]/.test(one.path)))
  assert.ok((await library(bob)).items.every((one) => one.id && one.title))
  assert.ok((await library(alice)).items.every((one) => path.isAbsolute(one.path)))
  assert.equal((await state(alice)).jobs.find((one) => one.id === 'b2')?.file, path.join(media, 'Downloads', 'b2.mp3'))
  assert.ok(path.isAbsolute((await state(dora)).settings.outDir))
})

test('activity lists are separate files per person', async () => {
  const entries = async (caller: Caller) => ((await host.handle({op: 'activityList'}, caller)) as {entries: {id: string}[]}).entries
  const mineBefore = (await entries(alice)).length
  await host.handle({op: 'activityRead', read: 'all'}, bob)
  await assert.rejects(host.handle({op: 'activityRemove', id: ''}, bob), /Invalid request/)
  assert.deepEqual(await entries(bob), [])
  assert.equal((await entries(alice)).length, mineBefore)
  assert.ok(fs.existsSync(path.join(config, 'people', 'bob')))
})
test('followed artists are each person\'s own, and a shared artist is read once', async () => {
  const following = async (caller: Caller) => (await host.handle({op: 'followingState'}, caller)) as {artists: {name: string; checkedOnce: boolean}[]}
  const settled = async (caller: Caller) => {
    const deadline = Date.now() + 10_000
    while (!(await following(caller)).artists.every((one) => one.checkedOnce) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  }
  pushed.length = 0
  await host.handle({op: 'followArtist', text: 'Shared Artist'}, bob)
  await settled(bob)
  assert.deepEqual((await following(bob)).artists.map((one) => one.name), ['Shared Artist'])
  assert.deepEqual((await following(alice)).artists, [])
  assert.deepEqual((await following(carol)).artists, [])
  await host.handle({op: 'followArtist', text: 'shared artist'}, carol)
  await settled(carol)
  assert.equal((await following(carol)).artists.length, 1)
  assert.deepEqual((await following(alice)).artists, [])
  // the second person's follow reused the first person's answer
  assert.deepEqual(asked, {channels: 1, releases: 1})
  const news = pushed.filter((entry) => entry.event.type === 'following')
  assert.ok(news.length > 0)
  assert.ok(news.every((entry) => entry.to === 'bob' || entry.to === 'carol'))
})

test('the primary person gets what the host holds, minus other people\'s spaces, plus who each shared space is shared with', async () => {
  const mine = ['downloads', 'music', 'videos', 'photos', 'favorites']
  const shown = (snapshot: Snapshot): Snapshot => ({
    ...snapshot,
    settings: {...snapshot.settings, library: {...snapshot.settings.library, spaces: snapshot.settings.library.spaces.filter((space) => mine.includes(space.id)).map((space) => (space.id === 'music' ? {...space, access: {everyone: 'view' as const}} : space))}},
  })
  assert.deepEqual(await state(alice), shown(host.snapshot()))
  const event: PushEvent = {type: 'snapshot', snapshot: host.snapshot()}
  assert.deepEqual(host.personalize(event, alice), {type: 'snapshot', snapshot: shown(host.snapshot())})
  const progress: PushEvent = {type: 'progress', progress: [{id: 'a1', status: 'downloading', percent: 5}]}
  assert.equal(host.personalize(progress, alice), progress)
})

test('events: progress and owner-only news are filtered per person', () => {
  const progress: PushEvent = {
    type: 'progress',
    progress: [
      {id: 'a1', status: 'downloading', percent: 5},
      {id: 'b1', status: 'downloading', percent: 9},
    ],
  }
  const forBob = host.personalize(progress, bob) as Extract<PushEvent, {type: 'progress'}>
  assert.deepEqual(forBob.progress.map((one) => one.id), ['b1'])
  assert.equal(host.personalize(progress, carol), undefined)
  assert.equal(host.personalize(progress, dora), progress)
  assert.equal(host.personalize({type: 'storage'} as unknown as PushEvent, bob), undefined)
  const snapshot = host.personalize({type: 'snapshot', snapshot: host.snapshot()}, bob) as Extract<PushEvent, {type: 'snapshot'}>
  assert.deepEqual(snapshot.snapshot.jobs.map((one) => one.id), ['b1', 'b2'])
})

test('on the web layer a person never receives events meant for someone else', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'web-'))
  const accounts = new Accounts({dir})
  const sessions = new Sessions({dir})
  const first = await accounts.createOwner('Ann', 'a long enough password')
  const second = await accounts.add(first.id, {name: 'Ben', password: 'another long password'})
  const primary = new Primary(dir)
  primary.resolve(accounts)
  assert.equal(primary.get(), first.id)
  const app = createServer({
    host: {
      handle: async () => null,
      media: async () => new Response(null),
      mediaName: async () => undefined,
      importCookiesFile: async () => ({}),
      personalize: (value, caller) => (caller.personId === second.id && (value as {type: string}).type === 'secret' ? undefined : {...(value as object), for: caller.personId}),
    },
    accounts,
    sessions,
    primary,
    dataDir: dir,
    webRoot: dir,
    version: '1',
  })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  const connect = async (personId: string) => {
    const token = sessions.create(personId, {kind: 'browser', label: 'test', address: '127.0.0.1'})
    const ws = new WebSocket(base.replace('http', 'ws') + '/api/v1/events', {headers: {Origin: base, Cookie: sessionCookie(token, {secure: false, maxAgeSeconds: 60}).split(';')[0]}})
    const got: {for?: string; type: string}[] = []
    ws.on('message', (data) => got.push(JSON.parse(data.toString())))
    await new Promise((resolve, reject) => {
      ws.once('open', resolve)
      ws.once('error', reject)
    })
    return {ws, got}
  }
  try {
    const a = await connect(first.id)
    const b = await connect(second.id)
    const b2 = await connect(second.id)
    app.push({type: 'hello'})
    app.push({type: 'secret'})
    app.push({type: 'mine'}, first.id)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.deepEqual(a.got, [{type: 'hello', for: first.id}, {type: 'secret', for: first.id}, {type: 'mine'}])
    assert.deepEqual(b.got, [{type: 'hello', for: second.id}])
    assert.deepEqual(b2.got, b.got)
    for (const client of [a, b, b2]) client.ws.close()
  } finally {
    await app.close()
  }
})

test('the first owner is recorded once and an old folder gets its earliest owner', async () => {
  const dir = fs.mkdtempSync(path.join(root, 'primary-'))
  const primary = new Primary(dir)
  assert.equal(primary.get(), undefined)
  primary.record('first')
  primary.record('second')
  assert.equal(new Primary(dir).get(), 'first')
  const old = fs.mkdtempSync(path.join(root, 'primary-'))
  const accounts = new Accounts({dir: old})
  const owner = await accounts.createOwner('Old', 'an old long password')
  const later = new Primary(old)
  later.resolve(accounts)
  assert.equal(new Primary(old).get(), owner.id)
})
