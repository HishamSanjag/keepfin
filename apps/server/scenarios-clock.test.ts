// A device with a clock far ahead cannot lose anyone's data: its writes may win, the others stay in history, everyone converges (spec section 5).
import assert from 'node:assert/strict'
import {after, before, test} from 'node:test'
import {historyOf, joinDevice, until, type Device} from './deviceKit.js'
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

test('a device a year ahead: its change wins the tie, the other name stays in history, and later edits elsewhere win again', async () => {
  const ahead = await join('ahead')
  const normal = await join('normal')
  await normal.put(1, 'Start')
  await until(() => ahead.titleOf(1) === 'Start', 'the song on the fast device')
  ahead.clock.t += 365 * 24 * 3600 * 1000
  await normal.rename(1, 'Normal edit')
  await ahead.rename(1, 'Future edit')
  await until(() => [ahead, normal].every((d) => d.titleOf(1) === 'Future edit'), 'both to agree on the later write')
  assert.equal(normal.titles().length, 1)
  const history = await historyOf(normal.root)
  assert.ok(history.includes('Normal edit') && history.includes('Future edit'), 'both names are in the history')
  // the normal device has seen the future time, so its next edit is later than that and wins
  await normal.rename(1, 'Edit after')
  await until(() => [ahead, normal].every((d) => d.titleOf(1) === 'Edit after'), 'the later edit to win on both')
})
