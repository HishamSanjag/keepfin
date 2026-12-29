// Spaces other people share with this PC's person, on the real server stack: the list is copied after each pass, "Keep on this PC" brings the
// files, offline only kept files play, and a space taken back removes its copy and its files at once.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {SharedItemsPage, SharedState} from '../../packages/shared/serverMode.js'
import {wav} from './librariesKit.js'
import {newPc, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
let pc: Pc
const owner = () => ({personId: stack.owner.id, role: 'owner' as const})
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 40_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(40)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const shared = () => pc.mode.state().shared
const space = (id: string) => shared()?.spaces.find((one) => one.id === id)
const sync = () => void pc.mode.handle('serverSyncNow', {})
const keptDir = () => path.join(pc.deviceDir, 'server-shared')
const read = async (stream: NodeJS.ReadableStream) => {
  const parts: Buffer[] = []
  for await (const chunk of stream) parts.push(chunk as Buffer)
  return Buffer.concat(parts)
}
const items = async (spaceId: string) => ((await pc.mode.handle('serverSharedItems', {shared: {spaceId}})) as SharedItemsPage).items

before(async () => {
  stack = await startStack()
  const first = await newPc(stack.root, 'shared-pc')
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  pc = await first.boot()
  await until(() => pc.mode.state().status.state === 'connected', 'the link')
  const source = path.join(stack.root, 'source')
  fs.mkdirSync(source)
  const files = (names: string[], from: number) =>
    names.map((name, n) => {
      const file = path.join(source, `${name}.wav`)
      fs.writeFileSync(file, wav(from + n))
      return file
    })
  await stack.host.handle({op: 'libraryImport', paths: files(['one', 'two'], 60), space: 'music', importMode: 'copy'}, owner())
  await stack.host.handle({op: 'libraryImport', paths: files(['three'], 90), space: 'downloads', importMode: 'copy'}, owner())
  for (const id of ['music', 'downloads']) await stack.host.handle({op: 'spaceAccess', id, access: {people: {[stack.bob.id]: 'view'}}}, owner())
})
after(async () => {
  await pc.stop().catch(() => undefined)
  await stack.close()
})

test('nothing is shown until something is shared; then the spaces come with their owner, level and counts, and the pages read from the copy', async () => {
  await until(() => (sync(), space('music')?.count === 2 && space('downloads')?.count === 1), 'both shared spaces on this PC')
  const music = space('music')!
  assert.deepEqual({ownerName: music.ownerName, level: music.level, kept: music.kept, offlineReady: music.offlineReady, online: shared()?.online}, {ownerName: 'Owner', level: 'view', kept: false, offlineReady: false, online: true})
  const page = (await pc.mode.handle('serverSharedItems', {shared: {spaceId: 'music', limit: 1}})) as SharedItemsPage
  assert.equal(page.items.length, 1)
  assert.ok(page.next)
  const rest = (await pc.mode.handle('serverSharedItems', {shared: {spaceId: 'music', after: page.next}})) as SharedItemsPage
  assert.equal(rest.items.length, 1)
  assert.equal(page.items[0].kept, false)
  assert.ok(!JSON.stringify(page).includes('sha256'), 'the screens never get hashes or paths')
  await assert.rejects(Promise.resolve(pc.mode.handle('serverSharedItems', {shared: {spaceId: 'nope'}})), /not shared/)
})

test('an item plays from the server while it answers, and its cover is none; a kept space is copied, hash-checked, and counted as always kept', async () => {
  const [song] = await items('music')
  const source = (await pc.mode.sharedSource(song.id))!
  assert.ok(source.name.endsWith('.wav'), 'the first bytes say what the file is')
  const opened = await source.open({start: 0, end: 99})
  assert.equal(opened.status, 206)
  assert.equal((await read(opened.stream)).length, 100)

  const before = pc.mode.state().keep?.alwaysBytes ?? 0
  await pc.mode.handle('serverSharedKeep', {shared: {spaceId: 'music', on: true}})
  await until(() => (sync(), space('music')?.offlineReady === true), 'the files of the kept space')
  const kept = space('music')!
  assert.ok(kept.keptBytes > 16_000)
  assert.equal(fs.readdirSync(path.join(keptDir(), 'files')).length, 2)
  for (const name of fs.readdirSync(path.join(keptDir(), 'files'))) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(keptDir(), 'files', name))).digest('hex'), name)
  assert.ok((pc.mode.state().keep?.alwaysBytes ?? 0) >= before + kept.keptBytes, 'kept shared files count as Always')
  assert.equal(space('downloads')?.kept, false)
  assert.equal(pc.titles().length, 0, 'never in the person\'s own library')
})

test('offline: the lists stay, kept files play, others refuse, and actions say they need the server', async () => {
  await stack.stop()
  await until(() => pc.mode.state().status.state === 'offline', 'the PC to notice')
  assert.equal(shared()?.online, false)
  assert.equal(shared()?.spaces.length, 2, 'the snapshot is read-only but still there')
  const [song] = await items('music')
  assert.equal(song.kept, true)
  assert.deepEqual((await read((await (await pc.mode.sharedSource(song.id))!.open()).stream)).subarray(0, 4).toString(), 'RIFF')
  const [other] = await items('downloads')
  assert.equal(other.kept, false)
  assert.equal(await pc.mode.sharedSource(other.id), undefined, 'a file that is not kept does not play without the server')
  await assert.rejects(Promise.resolve(pc.mode.handle('serverSharedFavorite', {shared: {itemId: song.id, on: true}})), /Needs the server/)
  await assert.rejects(Promise.resolve(pc.mode.handle('serverSharedAddToPlaylist', {shared: {itemId: song.id, playlistId: 'x'}})), /Needs the server/)
  await stack.start()
  await until(() => pc.mode.state().status.state === 'connected', 'the link to return')
})

test('Pause removes the kept shared files but not the choice: Resume brings them back', async () => {
  assert.equal(space('music')?.kept, true)
  await pc.mode.handle('serverPause', {pause: {getFirst: false}})
  assert.equal(fs.existsSync(path.join(keptDir(), 'files')), false)
  await pc.mode.handle('serverResume', {})
  await until(() => (sync(), space('music')?.offlineReady === true), 'the kept space to be complete again')
  assert.equal(fs.readdirSync(path.join(keptDir(), 'files')).length, 2)
})

test('favourite goes to the server as this person; taking the space back removes its copy and its files at once', async () => {
  const [song] = await items('music')
  await pc.mode.handle('serverSharedFavorite', {shared: {itemId: song.id, on: true}})
  assert.equal((await items('music')).find((one) => one.id === song.id)?.favorite, true)
  const theirs = (await stack.host.handle({op: 'libraryState'}, {personId: stack.bob.id, role: 'person'})) as {items: {id: string; favorite?: boolean}[]}
  assert.equal(theirs.items.find((one) => one.id === song.id)?.favorite, true, 'the server holds it for this person')

  await stack.host.handle({op: 'spaceAccess', id: 'music', access: {}}, owner())
  await until(() => (sync(), !space('music')), 'the space to leave the list')
  assert.equal(shared()?.spaces.length, 1)
  assert.equal(fs.readdirSync(path.join(keptDir(), 'files')).length, 0, 'its kept files are gone')
  assert.ok(!fs.existsSync(path.join(keptDir(), 'items', 'music.json')), 'and its list')
  assert.equal(await pc.mode.sharedSource(song.id), undefined)
  await assert.rejects(Promise.resolve(pc.mode.handle('serverSharedItems', {shared: {spaceId: 'music'}})), /not shared/)
  const state = (await pc.mode.handle('serverSharedState', {})) as SharedState
  assert.deepEqual(state.spaces.map((one) => one.id), ['downloads'])
})
