// A person removed while their computer is off: on reconnect the server answers "removed"; the computer's library stays its own, every file
// kept, and the link stops for good (spec section 5).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {newPc, type Pc} from './pcKit.js'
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

test('a removed person\'s offline computer is told it was removed, keeps its library and files, and stops syncing', async () => {
  const first = await newPc(stack.root, 'removed-pc')
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => pc.mode.state().status.state === 'connected', 'the link')
  await pc.put(1, 'Mine alone', pc.store.views().spaces.find((row) => row.fields.kind === 'music')!.id)
  await pc.stop()

  // the person is removed while the computer is off
  stack.accounts.remove(stack.owner.id, stack.bob.id)
  const back = await pc.boot()
  pcs.push(back)
  await until(() => back.mode.state().status.state === 'removed', 'the computer to be told it was removed')
  assert.ok(back.titles().includes('Mine alone'), 'the library stays')
  assert.ok(fs.existsSync(path.join(back.root, 'Music', 'Mine alone.wav')), 'every file stays')
  await delay(1000)
  assert.equal(back.mode.state().status.state, 'removed', 'the link stays stopped')
})
