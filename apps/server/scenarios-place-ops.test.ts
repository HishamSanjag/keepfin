// Get it on this PC, Remove from this PC and Free up space against the real server (dev-docs/plans/FILES-AND-PLACES.md R3 and R4): a file leaves
// only when the server answers that it holds it right now, never when it is the only copy or kept, and what was let go never comes back by itself.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {syncLibrary} from '../../packages/engine/net/sync.js'
import {ServerFiles} from '../../packages/engine/server/serverFiles.js'
import {KeepStore} from '../../packages/engine/server/serverKeep.js'
import {PlaceOps} from '../../packages/engine/server/serverPlaceOps.js'
import {itemId, joinDevice, until, type Device} from './deviceKit.js'
import {startStack, type Stack} from './stackKit.js'

const stop = new AbortController().signal
let stack: Stack
let tmp = ''
const devices: Device[] = []
before(async () => {
  stack = await startStack()
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-place-ops-'))
})
after(async () => {
  for (const device of devices) await device.stop().catch(() => undefined)
  await stack.close()
  fs.rmSync(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

const join = async (name: string, start: boolean) => {
  const device = await joinDevice(stack, stack.root, name, stack.bob, start)
  devices.push(device)
  if (start) await until(() => device.status().state === 'connected', `${name} to connect`)
  return device
}

/** A PC of the server's person with its keep choice, the files step and the place actions over them. */
async function pcWith(name: string, choice: Parameters<KeepStore['setChoice']>[0]) {
  const device = await join(name, false)
  const keep = new KeepStore(path.join(tmp, `keep-${name}`), device.connection.libraryId)
  await keep.setChoice(choice)
  const files = new ServerFiles({...device.filesDeps, keep, freeBytes: async () => Number.MAX_SAFE_INTEGER})
  const ops = new PlaceOps({files, keep, root: device.root, replicaId: device.filesDeps.replicaId, views: () => device.store.views(), place: device.filesDeps.place, reachable: () => true})
  const pass = async () => {
    await syncLibrary(device.filesDeps.client.asPeer(), device.lib)
    return files.run(stop)
  }
  return {device, keep, files, ops, pass}
}
const placed = (d: Device, n: number) => d.store.views().placements[itemId(n)]?.[d.filesDeps.replicaId]

test('Get it on this PC brings one file down that the keep rules did not want, and says it is coming and then here', async () => {
  const maker = await join('ops-maker-a', true)
  await maker.put(1, 'Far away')
  const pc = await pcWith('ops-pc-a', {mode: 'auto', capBytes: 1}) // nothing is wanted here
  await until(async () => (await pc.pass(), pc.device.store.views().items.some((i) => i.id === itemId(1))), 'the item to reach this PC', 40_000)
  assert.ok(!pc.device.hasFile('Far away'), 'not here')
  await until(async () => (await pc.ops.facts(itemId(1), stop))?.holds === true, 'the server to hold the file', 40_000)
  const before = await pc.ops.facts(itemId(1), stop)
  assert.equal(before?.holds, true, 'the server holds it')
  assert.equal(before?.coming, undefined)

  await pc.ops.get(itemId(1), stop)
  assert.ok(pc.device.hasFile('Far away'), 'the file is here')
  assert.equal(typeof placed(pc.device, 1), 'string', 'and recorded as held here')
  assert.equal(pc.files.placement(itemId(1))?.state, 'here')
})

test('Remove from this PC re-asks the server, deletes the file, records it, and a later pass does not bring it back (R3); Get brings it back', async () => {
  const maker = await join('ops-maker-b', true)
  await maker.put(11, 'Let go')
  const pc = await pcWith('ops-pc-b', {mode: 'everything'})
  await until(async () => (await pc.pass(), pc.device.hasFile('Let go')), 'the file to come down', 40_000)

  const result = await pc.ops.remove([itemId(11)], stop)
  assert.equal(result.files, 1)
  assert.deepEqual(result.refused, [])
  assert.ok(!pc.device.hasFile('Let go'), 'the file is gone from this PC')
  assert.equal(placed(pc.device, 11), null, 'this PC records that it no longer holds it')
  assert.equal(pc.device.store.views().items.find((i) => i.id === itemId(11))?.status, 'present', 'the item stays in the library')

  await pc.pass()
  await pc.pass()
  assert.ok(!pc.device.hasFile('Let go'), 'keep-everything does not bring back what was let go')

  await pc.ops.get(itemId(11), stop)
  assert.ok(pc.device.hasFile('Let go'), 'Get it on this PC does')
  await pc.pass()
  assert.ok(pc.device.hasFile('Let go'), 'and it stays')
})

test('Remove refuses the only copy and a kept item, with the plain reason', async () => {
  const pc = await pcWith('ops-pc-c', {mode: 'everything'})
  await pc.device.put(21, 'Only here') // never uploaded
  await pc.device.store.apply([{kind: 'item.place', body: {item: itemId(21), place: pc.device.filesDeps.replicaId, path: 'Music/Only here.wav'}}])
  const alone = await pc.ops.remove([itemId(21)], stop)
  assert.equal(alone.files, 0)
  assert.match(alone.refused[0].reason, /only copy/)
  assert.ok(pc.device.hasFile('Only here'), 'the file stays')

  await pc.pass() // now the server holds it
  await pc.keep.setAlways('item', itemId(21), true)
  const kept = await pc.ops.remove([itemId(21)], stop)
  assert.equal(kept.files, 0)
  assert.match(kept.refused[0].reason, /Stop keeping/)
  assert.ok(pc.device.hasFile('Only here'))
  await pc.keep.setAlways('item', itemId(21), false)
  assert.equal((await pc.ops.remove([itemId(21)], stop)).files, 1, 'not kept any more, the server holds it: it goes')
})

test('Free up space: the preview counts what the server holds minus what is kept, running it removes exactly those, and nothing is left to free', async () => {
  const maker = await join('ops-maker-d', true)
  await maker.put(31, 'Free one')
  await maker.put(32, 'Free two')
  await maker.put(33, 'Kept one')
  const pc = await pcWith('ops-pc-d', {mode: 'everything'})
  await until(async () => (await pc.pass(), ['Free one', 'Free two', 'Kept one'].every((t) => pc.device.hasFile(t))), 'all files to come down', 40_000)
  await pc.device.put(34, 'Alone') // only on this PC
  await pc.device.store.apply([{kind: 'item.place', body: {item: itemId(34), place: pc.device.filesDeps.replicaId, path: 'Music/Alone.wav'}}])
  const onDisk = fs.readdirSync(path.join(pc.device.root, 'Music')).length // other tests share this person's library
  await pc.keep.setAlways('item', itemId(33), true)

  const preview = await pc.ops.freeUp(true, stop)
  assert.equal(preview.files, onDisk - 2, 'every file the server holds, but the kept one and the lone one')
  assert.ok(preview.bytes > 0)
  assert.ok(pc.device.hasFile('Free one'), 'a preview removes nothing')

  const done = await pc.ops.freeUp(false, stop)
  assert.equal(done.files, preview.files)
  assert.equal(done.bytes, preview.bytes)
  assert.ok(!pc.device.hasFile('Free one') && !pc.device.hasFile('Free two'))
  assert.ok(pc.device.hasFile('Kept one') && pc.device.hasFile('Alone'), 'kept and only copies stay')
  assert.equal((await pc.ops.freeUp(true, stop)).files, 0, 'nothing to free now')
})

test('keeping one item brings back only what that rule covers, not every file this PC let go', async () => {
  const maker = await join('ops-maker-f', true)
  await maker.put(51, 'First gone')
  await maker.put(52, 'Second gone')
  const pc = await pcWith('ops-pc-f', {mode: 'everything'})
  await until(async () => (await pc.pass(), pc.device.hasFile('First gone') && pc.device.hasFile('Second gone')), 'files to come down', 40_000)
  await pc.ops.remove([itemId(51), itemId(52)], stop)
  assert.deepEqual((await pc.keep.read()).letGo.sort(), [itemId(51), itemId(52)].sort())
  assert.deepEqual(await pc.ops.covered('item', itemId(52)), [itemId(52)])
  const space = String(pc.device.store.views().items.find((i) => i.id === itemId(51))!.fields.space)
  assert.ok((await pc.ops.covered('space', space)).includes(itemId(51)), 'a space covers its items')
  await pc.keep.setLetGo(await pc.ops.covered('item', itemId(52)), false)
  assert.deepEqual((await pc.keep.read()).letGo, [itemId(51)], 'the other one stays let go')
})

test('offline, a file only this PC holds is not said to be on the server; one that is not here is', async () => {
  const pc = await pcWith('ops-pc-g', {mode: 'everything'})
  await pc.device.put(61, 'Made offline')
  await pc.device.store.apply([{kind: 'item.place', body: {item: itemId(61), place: pc.device.filesDeps.replicaId, path: 'Music/Made offline.wav'}}])
  const offline = new PlaceOps({files: pc.files, keep: pc.keep, root: pc.device.root, replicaId: pc.device.filesDeps.replicaId, views: () => pc.device.store.views(), place: pc.device.filesDeps.place, reachable: () => false})
  assert.equal((await offline.facts(itemId(61), stop))?.holds, false)
})

test('what Pause asks first: how many items only the server holds, and what this PC holds', async () => {
  const maker = await join('ops-maker-e', true)
  await maker.put(41, 'Held here')
  await maker.put(42, 'Only server')
  const pc = await pcWith('ops-pc-e', {mode: 'everything'})
  await until(async () => (await pc.pass(), pc.device.hasFile('Held here') && pc.device.hasFile('Only server')), 'files to come down', 40_000)
  await pc.ops.remove([itemId(42)], stop)
  const info = await pc.ops.pauseInfo()
  assert.equal(info.onlyOnServer, 1)
  assert.ok(info.onlyOnServerBytes > 0)
  assert.ok(info.held >= 1)

  const progress: [number, number][] = []
  const got = await pc.ops.fetchAll(stop, (done, total) => progress.push([done, total]))
  assert.deepEqual(got, {done: 1, total: 1}, 'Get them, then pause fetched what only the server held')
  assert.deepEqual(progress.at(-1), [1, 1])
  assert.equal((await pc.ops.pauseInfo()).onlyOnServer, 0)
})
