// An item deleted elsewhere (here: on the web page) while this PC holds its file: the PC moves the file to its Keepfin trash, never
// destroys it, and no scan brings the item back, on the PC or on the server.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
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
