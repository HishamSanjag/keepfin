// A member adds an item of the owner's shared space to a playlist of their own, as a device does (bearer request); the entry is a foreign one
// and must reach the member's PC replica, show there by its shared title, and survive a restart.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {SharedItemsPage} from '../../packages/shared/serverMode.js'
import {wav} from './librariesKit.js'
import {newPc, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
let pc: Pc
let itemId = ''
let listId = ''
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 40_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(40)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const sync = () => void pc.mode.handle('serverSyncNow', {})
const songsOf = (device: Pc) => {
  const list = device.store.views().playlists.find((one) => one.id === listId)
  return list ? JSON.stringify(list) : ''
}

before(async () => {
  stack = await startStack()
  const first = await newPc(stack.root, 'playlist-pc')
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  pc = await first.boot()
  await until(() => pc.mode.state().status.state === 'connected', 'the link')
  const source = path.join(stack.root, 'source')
  fs.mkdirSync(source)
  const file = path.join(source, 'shared song.wav')
  fs.writeFileSync(file, wav(70))
  const owner = {personId: stack.owner.id, role: 'owner' as const}
  await stack.host.handle({op: 'libraryImport', paths: [file], space: 'music', importMode: 'copy'}, owner)
  await stack.host.handle({op: 'spaceAccess', id: 'music', access: {people: {[stack.bob.id]: 'view'}}}, owner)
  await until(() => (sync(), pc.mode.state().shared?.spaces.some((space) => space.id === 'music' && space.count === 1) === true), 'the shared space')
  itemId = ((await pc.mode.handle('serverSharedItems', {shared: {spaceId: 'music'}})) as SharedItemsPage).items[0].id
})
after(async () => {
  await pc.stop().catch(() => undefined)
  await stack.close()
})

test('a foreign entry added through a device request reaches the PC replica and shows by its shared title', async () => {
  const token = stack.devices.enroll(stack.bob.id, {name: 'phone', platform: 'android'}).token
  const post = async (request: unknown) => {
    const res = await fetch(`${stack.url}/api/v1/request`, {method: 'POST', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body: JSON.stringify({request})})
    assert.equal(res.status, 200)
    return (await res.json()) as {result: {id: string}}
  }
  listId = (await post({op: 'collectionSave', collection: {name: 'Mixed'}})).result.id
  await post({op: 'collectionAdd', id: listId, ids: [itemId]})
  await until(() => (sync(), songsOf(pc).includes(itemId)), `the foreign entry in the PC replica: ${songsOf(pc)}`)
  const title = ((await pc.mode.handle('serverSharedItems', {shared: {spaceId: 'music'}})) as SharedItemsPage).items.find((one) => one.id === itemId)?.title
  assert.equal(title, 'shared song', 'the entry resolves through the shared snapshot')
  assert.equal(pc.titles().length, 0, 'the item is not in the PC\'s own library')
})

test('the foreign entry survives a restart of the PC', async () => {
  await pc.stop()
  pc = await pc.boot()
  await until(() => pc.mode.state().status.state === 'connected', 'the link')
  assert.ok(songsOf(pc).includes(itemId), songsOf(pc))
  sync()
  await delay(1500)
  assert.ok(songsOf(pc).includes(itemId), `still there after another pass: ${songsOf(pc)}`)
})
