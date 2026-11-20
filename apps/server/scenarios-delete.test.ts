// An item deleted elsewhere (here: on the web page) while this PC holds its file: the PC moves the file to its Keepfin trash, never
// destroys it, and no scan brings the item back, on the PC or on the server.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {randomUUID} from 'node:crypto'
import {defaultLibrarySettings, type LibrarySettings} from '../../packages/shared/library.js'
import {deleteItems, listTrash, restoreFromTrash} from '../../packages/engine/library/files.js'
import {LibraryIndex} from '../../packages/engine/library/index.js'
import {dataDir, openKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {StoreLibrary} from '../../packages/engine/store/persistence.js'
import {loadProfiles, profileDir} from '../../packages/engine/store/profiles.js'
import {newPc, uuidN, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
const pcs: Pc[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const pc of pcs) await pc.stop().catch(() => undefined)
  await stack.close()
})

const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 25_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(30)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const connect = async (name: string) => {
  const first = await newPc(stack.root, name)
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => pc.mode.state().status.state === 'connected', 'the link')
  return pc
}
const webItems = async () => ((await stack.host.handle({op: 'libraryState'}, bob())) as LibrarySnapshot).items

test('a deletion that arrives moves this PC\'s file to the trash and no scan brings the item back', async () => {
  const first = await newPc(stack.root, 'delete-pc')
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => pc.mode.state().status.state === 'connected', 'the link')

  await pc.put(7, 'Gone soon', pc.store.views().spaces.find((row) => row.fields.kind === 'music')!.id)
  const file = path.join(pc.root, 'Music', 'Gone soon.wav')
  await until(async () => (await webItems()).some((item) => item.title === 'Gone soon'), 'the song on the server')
  const onServer = (await webItems()).find((item) => item.title === 'Gone soon')!
  await until(() => fs.existsSync(file) && pc.mode.state().status.state === 'connected', 'the file on the PC')
  await delay(500) // the PC's own pass confirms the server holds the file

  await stack.host.handle({op: 'libraryDeleteFile', ids: [onServer.id]}, bob())
  await until(() => (void pc.mode.handle('serverSyncNow', {}), !pc.titles().includes('Gone soon')), 'the deletion on the PC')
  await until(() => !fs.existsSync(file), 'the file to leave its place')
  const trashed = path.join(pc.root, '.keepfin', 'trash', uuidN(7), 'Gone soon.wav')
  assert.ok(fs.existsSync(trashed), 'the file waits in the Keepfin trash')

  await pc.store.rescan({force: true})
  await pc.mode.handle('serverSyncNow', {})
  await delay(1000)
  assert.ok(!pc.titles().includes('Gone soon'), 'the item did not come back on the PC')
  assert.ok(!(await webItems()).some((item) => item.title === 'Gone soon'), 'the item did not come back on the server')
  assert.ok(!fs.existsSync(file), 'the file was not put back')
})

/** The library of a stopped PC, opened the way the app opens it: an index over the Keepfin store. */
async function openLibrary(pc: Pc) {
  const profiles = (await loadProfiles(pc.deviceDir))!
  const folder = await openKeepfinFolder(pc.root)
  if (!folder.ok) throw new Error('folder')
  const library = new StoreLibrary({deviceDir: pc.deviceDir, newId: randomUUID, now: Date.now, profileDir: profileDir(pc.deviceDir, profiles.current), store: {watch: false, flushIdleMs: 20}} as never)
  await library.open(folder.folder, pc.store.actorId)
  const index = new LibraryIndex({file: path.join(pc.deviceDir, 'unused', 'library.json'), artDir: path.join(dataDir(pc.root), 'art'), ffmpeg: () => undefined, persistence: library.persistence, newId: randomUUID, saveDelay: 10, pushDelay: 5, watchDelay: 30, watch: false, analyse: false})
  await index.init()
  const loaded = await library.persistence.reload()
  index.configure({...defaultLibrarySettings({downloads: '', music: '', videos: ''}), spaces: loaded.spaces!, routes: loaded.routes!} as LibrarySettings)
  return {index, close: async () => (await index.close(), await library.close())}
}
const deps = {trash: async (file: string) => void fs.rmSync(file, {force: true})}

test('an item deleted elsewhere can be restored from the Trash page, complete, and it syncs to the server', async () => {
  const pc = await connect('restore-pc')
  const music = pc.store.views().spaces.find((row) => row.fields.kind === 'music')!.id
  await pc.put(8, 'Restore me', music)
  await pc.store.apply([
    {kind: 'set.add', body: {set: 'favourites', element: uuidN(8)}},
    {kind: 'set.add', body: {set: `tags:${uuidN(8)}`, element: 'rock'}},
    {kind: 'item.set', body: {item: uuidN(8), field: 'duration', value: 187_000}},
  ])
  await pc.store.flush()
  await until(async () => (await webItems()).some((item) => item.title === 'Restore me'), 'the song on the server')
  await delay(500)
  const file = path.join(pc.root, 'Music', 'Restore me.wav')
  await stack.host.handle({op: 'libraryDeleteFile', ids: [uuidN(8)]}, bob())
  await until(() => (void pc.mode.handle('serverSyncNow', {}), !pc.titles().includes('Restore me') && !fs.existsSync(file)), 'the deletion and the file in the trash')
  await pc.stop()

  const library = await openLibrary(pc)
  const trash = await listTrash(pc.root)
  assert.deepEqual(trash.map((entry) => entry.title), ['Restore me'], 'the Trash page lists it by title')
  const result = await restoreFromTrash(library.index, pc.root, trash.map((entry) => entry.id), deps)
  assert.equal(result.done, 1, String(result.message))
  const back = library.index.lookup(uuidN(8))!
  assert.ok(back.favorite, 'the favourite survived')
  assert.deepEqual(back.userTags, ['rock'], 'the tags survived')
  assert.equal(back.duration, 187, 'the duration survived')
  assert.ok(fs.existsSync(file), 'the file is back in its place')
  await library.close()

  const again = await pc.boot()
  pcs.push(again)
  await until(() => again.mode.state().status.state === 'connected', 'the link after the restore')
  await until(() => (void again.mode.handle('serverSyncNow', {}), again.titles().includes('Restore me')), 'the item on the PC')
  await until(async () => (await webItems()).some((item) => item.title === 'Restore me'), 'the restored item on the server', 40_000)
  assert.ok(fs.existsSync(file), 'the file stayed')
})

test('a file only this PC held (never uploaded) of an item deleted elsewhere still goes to the trash', async () => {
  const pc = await connect('never-uploaded-pc')
  const music = pc.store.views().spaces.find((row) => row.fields.kind === 'music')!.id
  await stack.stop()
  await pc.put(9, 'Only here', music)
  const file = path.join(pc.root, 'Music', 'Only here.wav')
  // the deletion is made on this same PC's store by another device's op arriving: the item is deleted, the file was never uploaded
  const seen = pc.store.observed({items: [uuidN(9)]} as never)
  await pc.store.apply([{kind: 'item.delete', body: {item: uuidN(9), observedTags: seen.items?.[uuidN(9)]?.tags ?? [], observedHeads: seen.items?.[uuidN(9)]?.heads ?? []}}])
  await pc.store.flush()
  await stack.start()
  await until(() => !fs.existsSync(file), 'the file to leave its place', 40_000)
  assert.ok(fs.existsSync(path.join(pc.root, '.keepfin', 'trash', uuidN(9), 'Only here.wav')), 'it waits in the trash, not destroyed')
  const listed = await listTrash(pc.root)
  assert.ok(listed.some((entry) => entry.title === 'Only here'), 'and the Trash page lists it')
  assert.ok(!(await webItems()).some((item) => item.title === 'Only here'), 'the server never had it')
})