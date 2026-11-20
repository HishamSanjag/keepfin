// The Windows app's server mode with several addresses and the keep choices, on the real server stack.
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
const connected = (pc: Pc) => pc.mode.state().status.state === 'connected'
const DEAD = 'http://127.0.0.1:1'

/** A computer joined to the server and restarted into its library. */
async function joined(name: string): Promise<Pc> {
  const first = await newPc(stack.root, name)
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => connected(pc), 'the link')
  return pc
}
const serverJson = (pc: Pc) => path.join(pc.deviceDir, 'server.json')
const rewrite = (pc: Pc, change: (stored: Record<string, unknown>) => void) => {
  const stored = JSON.parse(fs.readFileSync(serverJson(pc), 'utf8'))
  change(stored)
  fs.writeFileSync(serverJson(pc), JSON.stringify(stored))
}

test('a saved address that is dead: the other address answers, is remembered, and shows as the one in use', async () => {
  const pc = await joined('twoAddresses')
  await pc.stop()
  rewrite(pc, (stored) => Object.assign(stored, {url: DEAD, addresses: [DEAD, stack.url]}))
  const again = await pc.boot()
  pcs.push(again)
  await until(() => connected(again), 'the link through the second address')
  const connection = again.mode.state().connection
  assert.equal(connection?.url, stack.url)
  assert.deepEqual(connection?.addresses, [DEAD, stack.url])
  assert.equal(JSON.parse(fs.readFileSync(serverJson(pc), 'utf8')).url, stack.url, 'the last good address is kept')
})

test('a connection saved with a single address starts as a list of one', async () => {
  const pc = await joined('oneAddress')
  await pc.stop()
  rewrite(pc, (stored) => delete stored.addresses)
  const again = await pc.boot()
  pcs.push(again)
  await until(() => connected(again), 'the link')
  assert.deepEqual(again.mode.state().connection?.addresses, [stack.url])
  await assert.rejects(Promise.resolve(again.mode.handle('serverAddressRemove', {address: stack.url})), /last address/)
})

test('adding an address needs the server to answer there as itself; the keep choice and an always-kept space are saved and shown', async () => {
  const pc = await joined('keeper')
  await assert.rejects(Promise.resolve(pc.mode.handle('serverAddressAdd', {address: DEAD})), /Nothing answered/)
  await assert.rejects(Promise.resolve(pc.mode.handle('serverAddressAdd', {address: 'not an address at all'})), /not an address/)
  const alias = stack.url.replace('127.0.0.1', 'localhost')
  const added = (await pc.mode.handle('serverAddressAdd', {address: alias})) as {connection?: {addresses: string[]}}
  assert.deepEqual(added.connection?.addresses, [stack.url, alias])

  await until(() => pc.mode.state().keep !== undefined, 'the keep state after a pass')
  assert.equal(pc.mode.state().keep?.mode, 'everything', 'plenty of room: keep everything by default')
  await pc.mode.handle('serverKeepSet', {keep: {mode: 'auto', capBytes: 5 * 1024 ** 3}})
  await pc.mode.handle('serverAlwaysSet', {always: {kind: 'space', id: pc.store.views().spaces[0].id, on: true}})
  await until(() => pc.mode.state().keep?.mode === 'auto' && pc.mode.state().keep?.always.spaces.length === 1, 'the choice to show')
  assert.equal(pc.mode.state().keep?.capBytes, 5 * 1024 ** 3)
  assert.equal(pc.mode.state().keep?.chosen, true)
  const saved = JSON.parse(fs.readFileSync(path.join(pc.deviceDir, 'server-keep.json'), 'utf8'))
  assert.equal(saved.choice.mode, 'auto')
  await assert.rejects(Promise.resolve(pc.mode.handle('serverKeepSet', {keep: {mode: 'sometimes'} as never})), /Connect/)
})
