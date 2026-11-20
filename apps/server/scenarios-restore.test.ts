// The server restored from an older backup (spec 1.5): it never reuses its own operation numbers, the devices bring back everything it lost
// (files included), and a device revoked after the backup stays revoked.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import type {Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {joinDevice, sha, until, type Device} from './deviceKit.js'
import {wav} from './librariesKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
const devices: Device[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const device of devices) await device.stop().catch(() => undefined)
  await stack.close()
})

const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const join = async (name: string) => {
  const device = await joinDevice(stack, stack.root, name)
  devices.push(device)
  await until(() => device.status().state === 'connected', `${name} to connect`)
  return device
}
const webTitles = async () => ((await stack.host.handle({op: 'libraryState'}, bob())) as LibrarySnapshot).items.map((item) => item.title).sort()
const serverHas = async (content: string) => !!(await (await stack.host.sync!.source.libraryFor(stack.bob.id))!.lib.findContent(content))
let uploads = 0
async function webSong(fill: number): Promise<void> {
  const file = path.join(stack.root, `web-${++uploads}.wav`)
  fs.writeFileSync(file, wav(fill))
  const music = ((await stack.host.handle({op: 'state'}, bob())) as Snapshot).settings.library.spaces.find((s) => s.type === 'folder' && s.kind === 'music' && !s.from)!.id
  await stack.host.importUploaded(music, file, '', bob())
}

/** The server is restored from a backup taken after one song; [restart] says whether the computer's app is restarted before it pushes the files. */
async function restoredServer(name: string, restart: boolean, fileWaitMs: number): Promise<void> {
  let device = await join(`${name}-a`)
  const other = await join(`${name}-b`)
  const n = restart ? 1 : 11 // item numbers are per library: the two tests must not share one
  await device.put(n, `${name} before`)
  await until(async () => (await webTitles()).includes(`${name} before`), 'the first song on the server')
  const backup = await stack.backup()

  // after the backup: a song from the web (the server writes it itself, with its own operation numbers) and one from a device
  const count = (await webTitles()).length
  await webSong(restart ? 31 : 41)
  await device.put(n + 1, `${name} after`)
  const after = sha(Buffer.from(`song ${n + 1} ${name} after`.repeat(50)))
  await until(async () => (await webTitles()).length >= count + 2 && (await serverHas(after)), 'the song and its file on the server')
  await until(() => device.titles().length === other.titles().length && device.titles().every((t) => device.hasFile(t)), 'the devices to hold the same songs and files')
  const all = device.titles().length

  await stack.restore(backup)
  assert.equal(await serverHas(after), false, 'the restored server really lost the file')

  // the devices push everything back
  await until(async () => (await webTitles()).length >= all, 'the songs back on the server', 40_000)
  if (restart) {
    await device.stop()
    device = await joinDevice(stack, stack.root, `${name}-a`)
    devices.push(device)
  }
  await until(() => serverHas(after), 'the file of the device song back on the server', fileWaitMs)

  // the server writes again: it must not reuse the numbers the devices already hold
  await webSong(restart ? 32 : 42)
  await until(() => device.titles().length === all + 1 && other.titles().length === all + 1, 'the new web song on both devices', 40_000)
  assert.deepEqual(device.store.findings(), [], 'no equivocation on the device')
  assert.deepEqual(other.store.findings(), [], 'no equivocation on the other device')
}

test('a server restored from an old backup: no operation number reused, and a restarted device brings back the songs and files the server lost', () => restoredServer('restart', true, 40_000))

test('the same with the app kept running through the restore: the device notices the server started again and offers its files again', () => restoredServer('running', false, 40_000))
test('a device revoked after the backup stays revoked when an older config comes back', async () => {
  const keep = await join('revoked-keep')
  const gone = await join('revoked-gone')
  const backup = await stack.backup()
  assert.ok(stack.devices.revoke(gone.connection.deviceId))
  await until(() => gone.status().state === 'removed', 'the revoked device to be told')
  await stack.restore(backup, ['config'])
  await keep.link.stop()
  await gone.link.stop()
  gone.link.start()
  await until(() => gone.status().state === 'removed', 'the revoked device to be refused again after the restore')
  keep.link.start()
  await until(() => keep.status().state === 'connected', 'the other device to connect')
})
