// A storage limit lowered while a device is offline with an offline download: the upload is refused, the item says so, nothing is deleted,
// and it goes up on the next pass once there is room (spec section 5).
import assert from 'node:assert/strict'
import {after, before, test} from 'node:test'
import {joinDevice, sha, until, type Device} from './deviceKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
let limit: number | undefined
let device: Device
before(async () => void (stack = await startStack({limitOf: () => limit})))
after(async () => {
  await device?.stop().catch(() => undefined)
  await stack.close()
})

const serverHas = async (content: string) => !!(await (await stack.host.sync!.source.libraryFor(stack.bob.id))!.lib.findContent(content))

test('no room on the server for an offline download: it stays on the device, listed as only here, and uploads once the limit is raised', async () => {
  device = await joinDevice(stack, stack.root, 'limited')
  await until(() => device.status().state === 'connected', 'the device to connect')
  await stack.stop()
  await until(() => device.status().state === 'offline', 'the device to notice')
  await device.put(1, 'Offline download')
  const content = sha(Buffer.from('song 1 Offline download'.repeat(50)))
  await device.flush()
  limit = 100
  await stack.start()

  await until(() => device.files.notOnServer().length === 1, 'the item to be listed as having no room on the server', 40_000)
  const refused = device.files.notOnServer()[0]
  assert.match(refused.message, /does not fit|full|room/i)
  assert.ok(device.hasFile('Offline download'), 'nothing is deleted')
  assert.equal(device.titles().length, 1)
  assert.equal(await serverHas(content), false, 'the server does not hold the file')

  limit = undefined
  device.link.syncNow()
  await until(() => serverHas(content), 'the file on the server after the limit was raised', 40_000)
  // the note clears when the upload is answered, a moment after the file lands
  await until(() => device.files.notOnServer().length === 0, 'the "only here" note to clear')
})
