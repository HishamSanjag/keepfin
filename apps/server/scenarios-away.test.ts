// A device that was away for weeks: the person's other device made hundreds of changes meanwhile (and merged its history files);
// the returning device catches up from where it stopped with nothing missing (spec section 5).
import assert from 'node:assert/strict'
import {after, before, test} from 'node:test'
import {formatVector, listSegments, vectorOf} from '../../packages/engine/net/segments.js'
import {joinDevice, until, type Device} from './deviceKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
const devices: Device[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const device of devices) await device.stop().catch(() => undefined)
  await stack.close()
})

const join = async (name: string) => {
  const device = await joinDevice(stack, stack.root, name)
  devices.push(device)
  await until(() => device.status().state === 'connected', `${name} to connect`)
  return device
}
const vectorText = async (device: Device) => formatVector(vectorOf(await listSegments(device.root)))

test('a device away while hundreds of changes were made and compacted catches up from its own vector and misses nothing', async () => {
  const away = await join('away')
  const busy = await join('busy')
  for (let n = 1; n <= 12; n++) await busy.put(n, `Song ${n}`)
  await until(() => away.titles().length === 12 && away.titles().every((t) => away.hasFile(t)), 'the away device to hold the first twelve songs')
  await away.link.stop()
  await away.flush() // the placements this PC recorded for the files that came down
  const before = await vectorText(away)

  // weeks of changes: 600 renames in 20 flushes (20 history files), then the device merges its history files
  for (let round = 0; round < 20; round++) {
    await busy.store.apply(Array.from({length: 30}, (_, i) => ({kind: 'item.set', body: {item: `00000000-0000-4000-8000-${String((i % 12) + 1).padStart(12, '0')}`, field: 'title', value: `Round ${round} song ${(i % 12) + 1}`}})))
    await busy.flush()
  }
  await busy.store.apply([{kind: 'item.add', body: {item: '00000000-0000-4000-8000-0000000000ff', fields: {media: 'audio', title: 'Brand new', space: busy.store.views().spaces[0].id, addedAt: 0}}}])
  await busy.flush()
  const stats = await busy.store.compact()
  assert.ok((await listSegments(busy.root)).filter((s) => s.actor === busy.store.actorId).length < 21, `the history files were merged (${JSON.stringify(stats)})`)
  const final = busy.titles()
  const server = (await stack.host.sync!.source.libraryFor(stack.bob.id))!.lib
  const holds = async () => (vectorOf(await listSegments(server.root, server.records)).get(busy.store.actorId) ?? 0) >= (vectorOf(await listSegments(busy.root)).get(busy.store.actorId) ?? 0)
  await until(holds, 'the server to hold the busy device history', 40_000)
  assert.equal(await vectorText(away), before, 'the away device has not moved')

  away.link.start()
  await until(() => away.titles().join('|') === final.join('|'), 'the returning device to match the busy one', 40_000)
  assert.deepEqual(away.store.findings(), [], 'no finding about the library')
  // the placements the away device recorded for its files travel to the other device too
  await until(async () => (await vectorText(away)) === (await vectorText(busy)), 'the same history on both', 40_000)
})
