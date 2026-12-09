// Places on the PC: a file that comes down is recorded as held here, a file let go is recorded as no longer held, and a missing record is repaired,
// all through the real Windows file step against the real server (dev-docs/plans/FILES-AND-PLACES.md R2).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {syncLibrary} from '../../packages/engine/net/sync.js'
import {KeepStore} from '../../packages/engine/server/serverKeep.js'
import {ServerFiles} from '../../packages/engine/server/serverFiles.js'
import {project} from '../../packages/engine/store/mapping.js'
import {notOnThisPc} from '../../packages/shared/library.js'
import {itemId, joinDevice, until, type Device} from './deviceKit.js'
import {startStack, type Stack} from './stackKit.js'

const NOW = 1_800_000_000_000
const DAY = 86_400_000
const stop = new AbortController().signal
let stack: Stack
let tmp = ''
const devices: Device[] = []
before(async () => {
  stack = await startStack()
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-places-'))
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
/** One pass of the file step, after the segments (the link does both by itself on a running device). */
const pass = async (device: Device, files: ServerFiles = device.files) => {
  await syncLibrary(device.filesDeps.client.asPeer(), device.lib)
  return files.run(stop)
}
/** The library as this PC projects it: the item as the library page would show it. */
const shown = (device: Device, n: number) => {
  const model = project(device.store.views(), {replicaId: device.filesDeps.replicaId, root: device.root, linked: {}, items: {}, collections: {}, art: new Set()})
  return model.items.find((entry) => entry.id === itemId(n))
}
const placed = (device: Device, n: number) => device.store.views().placements[itemId(n)]?.[device.filesDeps.replicaId]
const keepWith = async (device: Device, choice: Parameters<KeepStore['setChoice']>[0]) => {
  const keep = new KeepStore(path.join(tmp, `keep-${device.name}`), device.connection.libraryId)
  await keep.setChoice(choice)
  return new ServerFiles({...device.filesDeps, keep, freeBytes: async () => Number.MAX_SAFE_INTEGER, now: () => NOW})
}
const played = async (device: Device, n: number, ageDays: number) => {
  await device.store.apply([{kind: 'item.set', body: {item: itemId(n), field: 'lastPlayedAt', value: NOW - ageDays * DAY}}])
  await device.flush()
}

test('a file that comes down from the server is recorded as held on this PC, and the library says it is here', async () => {
  const maker = await join('places-maker', true)
  await maker.put(1, 'Came down')
  const pc = await join('places-pc-a', false)
  await until(async () => (await pass(pc), pc.hasFile('Came down')), 'the file to come down', 40_000)

  assert.equal(placed(pc, 1), 'Music/Came down.wav', 'this PC records the path relative to the Keepfin folder')
  const entry = shown(pc, 1)!
  assert.ok(!entry.missing, 'the library does not call it missing')
  assert.equal(notOnThisPc(entry), false, 'and not "not on this PC"')
})

test('automatic keep over its size lets a file go: the file is removed and the PC records that it no longer holds it', async () => {
  const maker = await join('places-maker-b', true)
  for (const [n, title, age] of [[11, 'Old one', 9], [12, 'Middle one', 5], [13, 'New one', 1]] as const) {
    await maker.put(n, title)
    await played(maker, n, age)
  }
  const pc = await join('places-pc-b', false)
  await until(async () => (await pass(pc), ['Old one', 'Middle one', 'New one'].every((t) => pc.hasFile(t))), 'all three files to come down', 40_000)
  assert.ok([11, 12, 13].every((n) => placed(pc, n)), 'each is recorded as held')

  const size = fs.statSync(path.join(pc.root, 'Music', 'New one.wav')).size
  const auto = await keepWith(pc, {mode: 'auto', capBytes: size})
  await pass(pc, auto)
  assert.ok(pc.hasFile('New one'), 'the newest play stays')
  assert.ok(!pc.hasFile('Old one') && !pc.hasFile('Middle one'), 'the older ones were let go')
  for (const n of [11, 12]) {
    assert.equal(placed(pc, n), null, `item ${n}: no longer held here is recorded`)
    assert.equal(notOnThisPc(shown(pc, n)!), true, `item ${n}: the library says it is not on this PC`)
  }
  assert.equal(placed(pc, 13), 'Music/New one.wav')
  assert.equal(notOnThisPc(shown(pc, 13)!), false)
  const item = pc.store.views().items.find((entry) => entry.id === itemId(11))
  assert.equal(item?.status, 'present', 'the item itself stays in the library')
})

test('a file on disk with no record for this PC is recorded', async () => {
  const pc = await join('places-pc-c', false)
  await pc.put(21, 'Unrecorded') // its record names another place, not this PC
  assert.equal(placed(pc, 21), undefined)
  await pass(pc)
  assert.equal(placed(pc, 21), 'Music/Unrecorded.wav')
  assert.equal(notOnThisPc(shown(pc, 21)!), false)
})

test('a file that is gone but that the server holds is recorded as no longer here; one nothing else holds keeps its record', async () => {
  const pc = await join('places-pc-d', false)
  await pc.put(31, 'Held by server')
  await pass(pc) // it goes up and is recorded here
  assert.equal(placed(pc, 31), 'Music/Held by server.wav')
  await pc.flush()

  await pc.put(32, 'Only here')
  await pc.store.apply([{kind: 'item.place', body: {item: itemId(32), place: pc.filesDeps.replicaId, path: 'Music/Only here.wav'}}])
  fs.rmSync(path.join(pc.root, 'Music', 'Only here.wav')) // before any pass: the server never held it
  fs.rmSync(path.join(pc.root, 'Music', 'Held by server.wav'))
  const auto = await keepWith(pc, {mode: 'auto', capBytes: 1}) // nothing is wanted here, so the file is not fetched again
  await auto.run(stop)

  assert.equal(placed(pc, 31), null, 'the server holds it: no longer held here')
  assert.equal(placed(pc, 32), 'Music/Only here.wav', 'nothing else holds it: the record stays (it shows as missing)')
})
