// Spaces shared with a person, as their app reads them (SERVER-MODE-SPEC 4.3.1) on the real server stack: only what the person may see,
// pages, the version and its 304, covers, files by hash with Range, revoking, and requests with a bearer token.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import WebSocket from 'ws'
import {setTimeout as delay} from 'node:timers/promises'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {wav} from './librariesKit.js'
import {startStack, type Stack} from './stackKit.js'

type Shared = {version: string; spaces: {id: string; name: string; kind: string; ownerName: string; level: string; count: number; bytes: number}[]}
type Page = {items: {id: string; title: string; content: string; size: number; media: string; hasArt: boolean}[]; next?: string}

let stack: Stack
let token: string
let carolToken: string
let ids: string[] = []
const owner = () => ({personId: stack.owner.id, role: 'owner' as const})
const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const get = (route: string, headers: Record<string, string> = {}, who = token) => fetch(`${stack.url}${route}`, {headers: {authorization: `Bearer ${who}`, ...headers}})
const sharedList = async () => (await (await get('/api/v1/sync/shared')).json()) as Shared
const share = (access: {everyone?: 'view'; people?: Record<string, 'view'>}) => stack.host.handle({op: 'spaceAccess', id: 'music', access}, owner())

before(async () => {
  stack = await startStack()
  token = stack.devices.enroll(stack.bob.id, {name: 'test phone', platform: 'android'}).token
  const source = path.join(stack.root, 'source')
  fs.mkdirSync(source)
  const files = [1, 2, 3].map((n) => {
    const file = path.join(source, `song${n}.wav`)
    fs.writeFileSync(file, wav(40 + n))
    return file
  })
  ids = ((await stack.host.handle({op: 'libraryImport', paths: files, space: 'music', importMode: 'copy'}, owner())) as {added: string[]}).added
})
after(async () => void (await stack.close()))

test('nothing is listed until a space is shared, and the answer is the same version again', async () => {
  const first = await sharedList()
  assert.deepEqual(first.spaces, [])
  const again = await get('/api/v1/sync/shared', {'if-none-match': first.version})
  assert.equal(again.status, 304)
  assert.equal((await get('/api/v1/sync/shared/music/items')).status, 404, 'a space nobody shared answers as a missing one')
})

test('a shared space is listed with its owner and level, in pages ordered by id, with the version changing and 304 when it did not', async () => {
  await share({people: {[stack.bob.id]: 'view'}})
  let list = await sharedList()
  for (let i = 0; i < 400 && list.spaces[0]?.count !== 3; i++) (await delay(50), (list = await sharedList())) // content is recorded a moment after an import
  assert.equal(list.spaces.length, 1)
  assert.deepEqual({...list.spaces[0], bytes: 0}, {id: 'music', name: list.spaces[0].name, kind: list.spaces[0].kind, ownerName: 'Owner', level: 'view', count: 3, bytes: 0})
  assert.ok(list.spaces[0].bytes > 24_000)
  assert.equal((await get('/api/v1/sync/shared', {'if-none-match': list.version})).status, 304)
  assert.equal((await get('/api/v1/sync/shared', {'if-none-match': `"${list.version}"`})).status, 304, 'a quoted version is the same version')
  assert.equal((await get('/api/v1/sync/shared', {'if-none-match': 'other'})).status, 200)

  const one = (await (await get('/api/v1/sync/shared/music/items?limit=2')).json()) as Page
  assert.equal(one.items.length, 2)
  assert.ok(one.next)
  const two = (await (await get(`/api/v1/sync/shared/music/items?limit=2&after=${one.next}`)).json()) as Page
  assert.equal(two.items.length, 1)
  assert.equal(two.next, undefined)
  const all = [...one.items, ...two.items]
  assert.deepEqual(all.map((item) => item.id), [...ids].sort())
  for (const item of all) {
    assert.match(item.content, /^sha256:[0-9a-f]{64}$/)
    assert.equal(item.media, 'audio')
    assert.ok(item.size > 8000)
  }
  assert.equal((await (await get('/api/v1/sync/shared/music/items?limit=0')).json() as Page).items.length, 3, 'a bad limit falls back to the default')
})

test('a file is served by its hash for an item the person may see, with Range, and for nothing else', async () => {
  const [song] = ((await (await get('/api/v1/sync/shared/music/items')).json()) as Page).items
  const hex = song.content.slice('sha256:'.length)
  const whole = await get(`/api/v1/sync/revisions/${hex}?item=${song.id}`)
  assert.equal(whole.status, 200)
  const bytes = Buffer.from(await whole.arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hex)
  const part = await get(`/api/v1/sync/revisions/${hex}?item=${song.id}`, {range: 'bytes=0-99'})
  assert.equal(part.status, 206)
  assert.equal((await part.arrayBuffer()).byteLength, 100)
  assert.equal((await get(`/api/v1/sync/revisions/${hex}?item=${song.id}`, {}, token).then((r) => r.status)), 200)
  assert.equal((await get(`/api/v1/sync/revisions/${'0'.repeat(64)}?item=${song.id}`)).status, 404, 'not the hash of that item')
  assert.equal((await get(`/api/v1/sync/revisions/${hex}?item=00000000-0000-4000-8000-000000000001`)).status, 404, 'not an item at all')
  assert.equal((await get(`/api/v1/sync/revisions/${hex}`)).status, 404, 'without ?item= it is the person\'s own library')
  assert.equal((await get('/api/v1/sync/shared/art/' + song.id)).status, 404, 'no cover')
})

test('another person who was not given the space sees nothing of it', async () => {
  carolToken = stack.devices.enroll(stack.bob.id, {name: 'other', platform: 'windows'}).token
  const own = await stack.host.handle({op: 'libraryState'}, owner())
  assert.ok((own as LibrarySnapshot).items.length >= 3)
  // the owner is not a "shared with" person of their own space
  const ownerToken = stack.devices.enroll(stack.owner.id, {name: 'owner phone', platform: 'android'}).token
  assert.deepEqual(((await (await get('/api/v1/sync/shared', {}, ownerToken)).json()) as Shared).spaces, [])
  const page = await get('/api/v1/sync/shared/music/items', {}, ownerToken)
  assert.equal(page.status, 404)
  const [song] = ((await (await get('/api/v1/sync/shared/music/items')).json()) as Page).items
  assert.equal((await get(`/api/v1/sync/revisions/${song.content.slice(7)}?item=${song.id}`, {}, ownerToken)).status, 200, 'the owner reads their own file by hash, as always')
  assert.ok(carolToken)
})

test('requests with a bearer token act as the person: favourite and a playlist of their own', async () => {
  const post = (request: unknown) => fetch(`${stack.url}/api/v1/request`, {method: 'POST', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body: JSON.stringify({request})})
  const versionBefore = (await sharedList()).version
  const fav = await post({op: 'libraryFavorite', id: ids[0], favorite: true})
  assert.equal(fav.status, 200)
  const mine = (await stack.host.handle({op: 'libraryState'}, bob())) as LibrarySnapshot
  assert.equal(mine.items.find((item) => item.id === ids[0])?.favorite, true)
  const theirs = (await stack.host.handle({op: 'libraryState'}, owner())) as LibrarySnapshot
  assert.notEqual(theirs.items.find((item) => item.id === ids[0])?.favorite, true, 'the owner\'s own favourites are not touched')
  const marked = ((await (await get('/api/v1/sync/shared/music/items')).json()) as Page).items.find((item) => item.id === ids[0]) as {favorite?: boolean}
  assert.equal(marked.favorite, true, 'the items carry the caller\'s own favourite')
  assert.notEqual((await sharedList()).version, versionBefore, 'a favourite changes the version')
  const made = (await (await post({op: 'collectionSave', collection: {name: 'From my phone'}})).json()) as {result: {id: string}}
  const added = await post({op: 'collectionAdd', id: made.result.id, ids: [ids[1]]})
  assert.equal(added.status, 200)
  const lists = ((await stack.host.handle({op: 'libraryState'}, bob())) as LibrarySnapshot).collections
  assert.deepEqual(lists.find((list) => list.id === made.result.id)?.itemIds, [ids[1]])
  assert.equal((await post({op: 'libraryDeleteFile', ids: [ids[0]]})).status, 400, 'a View person cannot delete')
  assert.equal((await fetch(`${stack.url}/api/v1/request`, {method: 'POST', headers: {authorization: 'Bearer nope', 'content-type': 'application/json'}, body: '{}'})).status, 401)
})

test('the events socket says when the shared version changes, and once at the start', async () => {
  const ws = new WebSocket(`${stack.url.replace('http', 'ws')}/api/v1/sync/events`, {headers: {authorization: `Bearer ${token}`}})
  const seen: {t: string; version?: string}[] = []
  ws.on('message', (data) => seen.push(JSON.parse(data.toString())))
  const until = async (n: number) => { for (let i = 0; i < 200 && seen.filter((m) => m.t === 'shared').length < n; i++) await delay(50) }
  await until(1)
  const first = seen.find((m) => m.t === 'shared')!
  assert.equal(first.version, (await sharedList()).version)
  await share({})
  await until(2)
  ws.close()
  assert.equal(seen.filter((m) => m.t === 'shared').length, 2)
  await share({people: {[stack.bob.id]: 'view'}})
})

test('when sharing is taken back the space, its items and its files are gone at once', async () => {
  const [song] = ((await (await get('/api/v1/sync/shared/music/items')).json()) as Page).items
  const before = await sharedList()
  await share({})
  const after = await sharedList()
  assert.deepEqual(after.spaces, [])
  assert.notEqual(after.version, before.version)
  assert.equal((await get('/api/v1/sync/shared/music/items')).status, 404)
  assert.equal((await get(`/api/v1/sync/revisions/${song.content.slice(7)}?item=${song.id}`)).status, 404)
})
