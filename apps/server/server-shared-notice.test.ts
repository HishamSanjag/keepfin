// The events notice {t:'shared'} makes the PC refresh at once: a revoked share is gone from the PC within seconds, with no sync nudge.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {wav} from './librariesKit.js'
import {newPc, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
let pc: Pc
const owner = () => ({personId: stack.owner.id, role: 'owner' as const})
const until = async (check: () => boolean | Promise<boolean>, what: string, ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(40)
  }
  assert.fail(`timed out waiting for ${what}`)
}

before(async () => {
  stack = await startStack()
  const first = await newPc(stack.root, 'notice-pc')
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join', 40_000)
  await first.stop()
  pc = await first.boot()
  await until(() => pc.mode.state().status.state === 'connected', 'the link', 40_000)
})
after(async () => {
  await pc.stop().catch(() => undefined)
  await stack.close()
})

test('revoking a kept share removes the snapshot and the kept files within seconds, with no sync nudge', async () => {
  const source = path.join(stack.root, 'source')
  fs.mkdirSync(source)
  const file = path.join(source, 'one.wav')
  fs.writeFileSync(file, wav(61))
  await stack.host.handle({op: 'libraryImport', paths: [file], space: 'music', importMode: 'copy'}, owner())
  await stack.host.handle({op: 'spaceAccess', id: 'music', access: {people: {[stack.bob.id]: 'view'}}}, owner())
  // the notice alone brings the list (no serverSyncNow here)
  await until(() => pc.mode.state().shared?.spaces.some((space) => space.id === 'music') === true, 'the share to appear by notice', 10_000)
  await pc.mode.handle('serverSharedKeep', {shared: {spaceId: 'music', on: true}})
  const kept = path.join(pc.deviceDir, 'server-shared', 'files')
  // the server may not have the file ready at first: the PC asks again after 2, 4 and 8 s
  await until(() => fs.existsSync(kept) && fs.readdirSync(kept).length === 1, 'the kept file', 25_000)

  await stack.host.handle({op: 'spaceAccess', id: 'music', access: {}}, owner())
  await until(() => !pc.mode.state().shared?.spaces.some((space) => space.id === 'music') && fs.readdirSync(kept).length === 0, 'the snapshot and kept files to go', 6_000)
})
