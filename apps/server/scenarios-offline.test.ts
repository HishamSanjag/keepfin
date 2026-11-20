// Failure scenarios with the server OFF: devices of one person keep working and agree when the server is back (spec section 5).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {keyBetween} from '../../packages/shared/core/sync.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {historyOf, itemId, joinDevice, until, type Device} from './deviceKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
const devices: Device[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const device of devices) await device.stop().catch(() => undefined)
  await stack.close()
})

const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const connected = (device: Device) => device.status().state === 'connected'
const join = async (name: string) => {
  const device = await joinDevice(stack, stack.root, name)
  devices.push(device)
  await until(() => connected(device), `${name} to connect`)
  return device
}
const webTitles = async () => ((await stack.host.handle({op: 'libraryState'}, bob())) as LibrarySnapshot).items.map((item) => item.title).sort()
const playlistsOf = (device: Device) => device.store.views().playlists
const favourites = (device: Device) => device.store.views().sets.favourites ?? []

test('two devices edit the same song while the server is off: the playlist add and the favourite survive, the later name wins everywhere, the other name stays in history', async () => {
  const a = await join('edit-a')
  const b = await join('edit-b')
  await a.put(1, 'Original')
  await until(() => b.titleOf(1) === 'Original' && b.hasFile('Original'), 'the song and its file on the other device')
  await until(async () => (await webTitles()).includes('Original'), 'the song on the server')

  await stack.stop()
  await until(() => a.status().state === 'offline' && b.status().state === 'offline', 'both devices to notice the server is off')
  // A renames first and adds the song to a playlist; B renames later and favourites it
  await a.rename(1, 'Name from A')
  await a.store.apply([
    {kind: 'playlist.add', body: {playlist: '00000000-0000-4000-8000-0000000000b1', fields: {kind: 'playlist', name: 'Mix'}}},
    {kind: 'entry.insert', body: {playlist: '00000000-0000-4000-8000-0000000000b1', entry: '00000000-0000-4000-8000-0000000000e1', item: itemId(1), key: keyBetween(null, null)}},
  ])
  b.clock.t += 60_000
  await b.rename(1, 'Name from B')
  await b.store.apply([{kind: 'set.add', body: {set: 'favourites', element: itemId(1)}}])
  await a.flush()
  await b.flush()

  await stack.start()
  const agreed = (d: Device) => d.titleOf(1) === 'Name from B' && favourites(d).includes(itemId(1)) && playlistsOf(d).length === 1
  const state = () => [a, b].map((d) => JSON.stringify([d.titleOf(1), favourites(d), playlistsOf(d).length, d.status().state])).join(' | ')
  await until(() => [a, b].every(agreed), 'both devices to agree with no help', 40_000).catch((e) => {
    throw new Error(`${e.message}: ${state()}`)
  })
  await until(async () => (await webTitles()).includes('Name from B'), 'the server to agree')
  for (const device of [a, b]) {
    assert.equal(device.titles().length, 1, 'no item lost or doubled')
    assert.ok(device.hasFile('Original'), 'the file is still there')
  }
  const history = await historyOf(a.root)
  assert.ok(history.includes('Name from A') && history.includes('Name from B'), 'the other name is still in the history')
})

test('a song deleted on one device while another plays it offline: it is deleted on every replica, nothing is lost silently, the plays are kept', async () => {
  const a = await join('del-a')
  const b = await join('del-b')
  await a.put(2, 'Doomed')
  await until(() => b.titleOf(2) === 'Doomed' && b.hasFile('Doomed'), 'the song on the other device')
  await until(() => a.files.keepState() !== undefined, 'a pass of files')

  await stack.stop()
  await until(() => a.status().state === 'offline' && b.status().state === 'offline', 'both devices offline')
  const seen = a.store.observed({items: [itemId(2)]} as never)
  await a.store.apply([{kind: 'item.delete', body: {item: itemId(2), observedTags: seen.items?.[itemId(2)]?.tags ?? [], observedHeads: seen.items?.[itemId(2)]?.heads ?? []}}])
  await b.store.apply([{kind: 'item.set', body: {item: itemId(2), field: `plays@${b.store.actorId}`, value: 3}}])
  await a.flush()
  await b.flush()

  await stack.start()
  await until(() => a.titleOf(2) === undefined && b.titleOf(2) === undefined, 'the delete on both devices', 40_000)
  await until(async () => !(await webTitles()).includes('Doomed'), 'the delete on the server')
  // the deletion moves each device's file to its Keepfin trash (30 days); the sync never destroys a file
  await until(() => [a, b].every((d) => fs.existsSync(path.join(d.root, '.keepfin', 'trash', itemId(2), 'Doomed.wav'))), 'both files in the trash', 40_000)
  const view = b.store.views().items.find((item) => item.id === itemId(2))!
  assert.equal(view.fields[`plays@${b.store.actorId}`], 3, 'the plays are recorded')
})

test('three devices of one person all converge on the same library', async () => {
  const [a, b, c] = [await join('tri-a'), await join('tri-b'), await join('tri-c')]
  await a.put(10, 'From A')
  await b.put(11, 'From B')
  await c.put(12, 'From C')
  const all = ['From A', 'From B', 'From C']
  await until(() => [a, b, c].every((d) => all.every((t) => d.titles().includes(t) && d.hasFile(t))), 'every device to hold every song and file', 40_000)
  await until(async () => all.every((t) => webTitles().then((w) => w.includes(t))) !== undefined && (await webTitles()).filter((t) => all.includes(t)).length === 3, 'the server to hold all three')
})
