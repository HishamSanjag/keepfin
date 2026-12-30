// Pause using the server, Resume and Leave the server on the real server stack (dev-docs/plans/FILES-AND-PLACES.md section 8): pausing keeps the
// sign-in and the library and survives a restart; leaving forgets the sign-in; neither deletes a file.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {keyBetween} from '../../packages/shared/core/sync.js'
import {joinDevice, until as deviceUntil, type Device} from './deviceKit.js'
import {newPc, uuidN, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

let stack: Stack
const pcs: Pc[] = []
const devices: Device[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const pc of pcs) await pc.stop().catch(() => undefined)
  for (const device of devices) await device.stop().catch(() => undefined)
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
const state = (pc: Pc) => pc.mode.state().status.state

async function joined(name: string): Promise<Pc> {
  const first = await newPc(stack.root, name)
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the join')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => state(pc) === 'connected', 'the link')
  return pc
}

test('Pause keeps the sign-in and the library, stops the link, survives a restart, and Resume carries on', async () => {
  const pc = await joined('pausePc')
  const pushed: string[] = []
  const answer = (await pc.mode.handle('serverPause', {pause: {getFirst: false}})) as {status: {state: string}; connection?: unknown}
  pushed.push(answer.status.state)
  assert.equal(state(pc), 'paused')
  assert.ok(pc.mode.state().connection, 'the sign-in is kept')
  assert.equal(pc.mode.state().needsCombine, undefined, 'a paused PC is not asking to combine')
  assert.equal(JSON.parse(fs.readFileSync(path.join(pc.deviceDir, 'server.json'), 'utf8')).paused, true, 'saved on disk')

  await pc.stop()
  const again = await pc.boot()
  pcs.push(again)
  await delay(300)
  assert.equal(state(again), 'paused', 'still paused after the restart: no link started')
  assert.ok(again.mode.state().connection)

  await again.mode.handle('serverResume', {})
  await until(() => state(again) === 'connected', 'the link after Resume')
  assert.equal(JSON.parse(fs.readFileSync(path.join(again.deviceDir, 'server.json'), 'utf8')).paused, undefined)
})

test('Pause with Get them first fetches nothing when nothing is only on the server, then pauses; the questions answer in counts', async () => {
  const pc = await joined('pauseGetPc')
  const info = (await pc.mode.handle('serverPauseInfo', {})) as {onlyOnServer: number; held: number}
  assert.equal(typeof info.onlyOnServer, 'number')
  await pc.mode.handle('serverPause', {pause: {getFirst: true}})
  assert.equal(state(pc), 'paused')
})

test('Leave the server forgets the sign-in and keeps the library; the PC then reads as no server', async () => {
  const pc = await joined('leavePc')
  await pc.mode.handle('serverDisconnect', {})
  assert.equal(pc.mode.state().connection, undefined)
  assert.equal(state(pc), 'idle')
  assert.equal(fs.existsSync(path.join(pc.deviceDir, 'server.json')), false, 'the sign-in is forgotten')
})

test('a paused PC can leave too', async () => {
  const pc = await joined('pauseLeavePc')
  await pc.mode.handle('serverPause', {pause: {getFirst: false}})
  await pc.mode.handle('serverDisconnect', {})
  assert.equal(pc.mode.state().connection, undefined)
  assert.equal(state(pc), 'idle')
})

test('Leave the server makes this PC its own library with exactly the items it holds a file for; playlists keep only those; no file moves; the sign-in goes', async () => {
  const maker = await joinDevice(stack, stack.root, 'leave-maker', stack.bob, true)
  devices.push(maker)
  await deviceUntil(() => maker.status().state === 'connected', 'the maker to connect')
  for (const [n, title] of [[1, 'Leave held one'], [2, 'Leave held two'], [3, 'Leave server only']] as const) await maker.put(n, title)

  const pc = await joined('leaveForkPc')
  const oldId = pc.library.libraryId
  const music = (title: string) => path.join(pc.root, 'Music', `${title}.wav`)
  await until(() => ['Leave held one', 'Leave held two', 'Leave server only'].every((t) => fs.existsSync(music(t))), 'all files to come down', 40_000)
  // one item goes back to being only on the server (its file leaves this PC by Remove from this PC)
  const items = () => pc.store.views().items
  const only = items().find((i) => i.fields.title === 'Leave server only')!
  // the file is on the disk a moment before the library records it; only then can it be removed
  await until(async () => ((await pc.mode.handle('serverItemRemove', {items: [only.id]})) as {files: number}).files === 1, 'the file to be recorded and removed')
  assert.equal(fs.existsSync(music('Leave server only')), false)
  const held = items().find((i) => i.fields.title === 'Leave held one')!
  await pc.store.apply([
    {kind: 'playlist.add', body: {playlist: uuidN(900), fields: {kind: 'playlist', name: 'Mixed'}}},
    {kind: 'entry.insert', body: {playlist: uuidN(900), entry: uuidN(901), item: held.id, key: keyBetween(null, null)}},
    {kind: 'entry.insert', body: {playlist: uuidN(900), entry: uuidN(902), item: only.id, key: keyBetween(keyBetween(null, null), null)}},
  ] as never)
  await pc.store.flush()
  const filesBefore = fs.readdirSync(path.join(pc.root, 'Music')).sort()

  const launches = pc.relaunches
  await pc.mode.handle('serverDisconnect', {})
  await until(() => pc.relaunches > launches || pc.combines.at(-1)?.error !== undefined || pc.combines.at(-1)?.paused !== undefined, 'the library to switch', 60_000)
  assert.ok(pc.relaunches > launches, JSON.stringify(pc.combines.at(-1)))
  assert.equal(fs.existsSync(path.join(pc.deviceDir, 'server.json')), false, 'the sign-in is forgotten')
  await pc.stop()
  const after = await pc.boot()
  pcs.push(after)

  assert.notEqual(after.library.libraryId, oldId, 'a library of its own, with a new id')
  assert.deepEqual(after.titles(), ['Leave held one', 'Leave held two'], 'exactly the items with a file here; the server-only one is not in this PC\'s library')
  const views = after.store.views()
  const list = views.playlists.find((p) => p.fields.name === 'Mixed')
  assert.deepEqual(list?.songs.map((s) => views.items.find((i) => i.id === s.item)?.fields.title), ['Leave held one'], 'the playlist keeps only the held entry')
  assert.deepEqual(fs.readdirSync(path.join(pc.root, 'Music')).sort(), filesBefore, 'no file moved or was deleted by leaving')
  assert.equal(maker.store.views().items.filter((i) => i.status === 'present').length, 3, 'the server\'s library is untouched: it still has all three items')
})

test('signed out by a new password: Sign in again keeps everything; a wrong password or another person changes nothing', async () => {
  const pc = await joined('againPc')
  const before = pc.mode.state().connection!
  await stack.accounts.setPassword(stack.owner.id, stack.bob.id, 'a new password for bob')
  stack.devices.signOutPerson(stack.bob.id)
  await until(() => (void pc.mode.handle('serverSyncNow', {}), state(pc) === 'signedOut'), 'the PC to notice')
  const saved = () => fs.readFileSync(path.join(pc.deviceDir, 'server.json'), 'utf8')
  const kept = saved()
  await assert.rejects(pc.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password}), /password is not right/)
  await assert.rejects(pc.mode.connect({url: stack.url, person: stack.owner.name, password: stack.owner.password}), /Sign in as Bob/)
  assert.equal(saved(), kept)
  assert.equal(state(pc), 'signedOut')
  const relaunches = pc.relaunches
  await pc.mode.connect({url: stack.url, person: stack.bob.name, password: 'a new password for bob'})
  await until(() => state(pc) === 'connected', 'the link after signing in again')
  assert.equal(pc.relaunches, relaunches, 'the same library goes on, no restart')
  assert.deepEqual(pc.mode.state().connection?.addresses, before.addresses)
  await stack.accounts.setPassword(stack.owner.id, stack.bob.id, stack.bob.password)
})

test('Leave takes the history of the account with it', async () => {
  const pc = await joined('historyPc')
  const file = path.join(pc.deviceDir, 'server-jobs-history.json')
  fs.writeFileSync(file, '{}')
  await pc.mode.handle('serverDisconnect', {})
  assert.equal(fs.existsSync(file), false)
})

