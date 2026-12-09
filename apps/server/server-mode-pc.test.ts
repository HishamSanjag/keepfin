// The Windows app's server mode on the real server stack: the way in (an empty computer takes the server's library, one with a library
// goes through the Combine review), a restart that resumes the link, and leaving the server without losing anything.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {Snapshot} from '../../packages/shared/contracts.js'
import {wav} from './librariesKit.js'
import {listSegments, vectorOf} from '../../packages/engine/net/segments.js'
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
const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const credentials = () => ({url: stack.url, person: stack.bob.name, password: stack.bob.password})
const sha = (bytes: Buffer | string) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
let uploads = 0
/** A song added through the web page as Bob. */
async function webSong(fill: number): Promise<void> {
  const file = path.join(stack.root, `web-${++uploads}.wav`)
  fs.writeFileSync(file, wav(fill))
  const music = ((await stack.host.handle({op: 'state'}, bob())) as Snapshot).settings.library.spaces.find((space) => space.type === 'folder' && space.kind === 'music' && !space.from)!.id
  await stack.host.importUploaded(music, file, '', bob())
}
/** Whether Bob's library on the server holds a file with this content (item, placement and file all there). */
async function serverHas(content: string): Promise<boolean> {
  return !!(await (await stack.host.sync!.source.libraryFor(stack.bob.id))!.lib.findContent(content))
}
const connected = (pc: Pc) => pc.mode.state().status.state === 'connected'

test('a computer with no library takes the server\'s as its own, the app restarts into it and the link resumes', async () => {
  await webSong(11)
  const pc = await newPc(stack.root, 'empty')
  pcs.push(pc)
  assert.equal(pc.mode.state().connection, undefined)

  const result = await pc.mode.connect(credentials())
  assert.equal(result.joining, true)
  assert.equal(result.needsCombine, undefined)
  assert.equal(result.state.connection?.personName, 'Bob')
  await until(() => pc.relaunches === 1, 'the app to restart onto the server library')
  assert.equal(pc.combines.at(-1)?.phase, 'done')
  await assert.rejects(pc.mode.connect(credentials()), /already connected/)

  // the restart: the saved connection resumes and the link syncs
  await pc.stop()
  const again = await pc.boot()
  pcs.push(again)
  assert.notEqual(again.library.libraryId, pc.library.libraryId, 'the computer now holds the server library')
  await until(() => connected(again), 'the link to connect after the restart')
  assert.equal(again.mode.state().connection?.libraryId, again.library.libraryId)
  assert.equal(again.mode.state().needsCombine, undefined)
  assert.ok(again.pushes.some((state) => state.status.state === 'syncing' || state.status.state === 'connected'), 'the status was pushed')
  await until(() => again.titles().length === 1, 'the server song on the computer')

  // both ways: a song from the web reaches the computer with its file, one made here reaches the server with its file
  await webSong(12)
  // the server tells a device of a web change once its outbox is flushed (30 s idle); asking sooner is answered at once
  await until(() => (void again.mode.handle('serverSyncNow', {}), again.titles().length === 2), 'the second web song on the computer')
  await again.put(5, 'Made on the PC', again.store.views().spaces.find((row) => row.fields.kind === 'music')!.id)
  const bytes = fs.readFileSync(path.join(again.root, 'Music', 'Made on the PC.wav'))
  await until(async () => serverHas(sha(bytes)), 'the computer\'s song and file on the server')
  await until(() => (void again.mode.handle('serverSyncNow', {}), fs.readdirSync(again.root, {recursive: true})).filter((name) => String(name).endsWith('.wav')).length >= 3, 'the web songs\' files on the computer')
})

test('a computer with a library is asked to combine; after the combine there is one library on both sides', async () => {
  const pc = await newPc(stack.root, 'busy')
  pcs.push(pc)
  await pc.put(1, 'First here')
  await pc.put(2, 'Second here')
  const mine = ['First here', 'Second here']

  const result = await pc.mode.connect(credentials())
  assert.equal(result.needsCombine, true)
  assert.equal(result.joining, undefined)
  assert.equal(pc.relaunches, 0)
  assert.equal(pc.mode.state().needsCombine, true)
  assert.equal(pc.mode.state().status.state, 'idle')

  await pc.mode.handle('serverCombinePreview', {}, {keep: 'theirs'})
  // the review runs on in the background; the screens follow its pushes, and so does this test
  await until(() => pc.combines.at(-1)?.phase === 'ready', 'the review to be ready')
  const review = pc.combines.at(-1) as unknown as {phase: string; preview?: {items: number; added: number}}
  assert.equal(review.preview?.items, 2)
  assert.equal(review.preview?.added, 2)

  await pc.mode.handle('serverCombineStart', {}, {keep: 'theirs'})
  await until(() => pc.relaunches === 1, 'the combine to finish')
  assert.equal(pc.combines.at(-1)?.phase, 'done')
  await pc.stop()
  const again = await pc.boot()
  pcs.push(again)
  await until(() => connected(again), 'the link to connect after the combine')
  for (const title of mine) assert.ok(again.titles().includes(title), `${title} is in the combined library`)
  // the computer's operations are on the server: its actor appears in the server library's version vector
  const server = (await stack.host.sync!.source.libraryFor(stack.bob.id))!.lib
  const here = vectorOf(await listSegments(again.root, again.library.records))
  await until(async () => {
    const theirs = vectorOf(await listSegments(server.root, server.records))
    return [...here].every(([actor, seq]) => (theirs.get(actor) ?? 0) >= seq)
  }, 'every operation of the computer on the server')
})

test('leaving the server keeps the library and every file, and stops the sync', async () => {
  const pc = await newPc(stack.root, 'leaver')
  pcs.push(pc)
  await pc.mode.connect(credentials())
  await until(() => pc.relaunches === 1, 'the join to finish')
  await pc.stop()
  const joined = await pc.boot()
  pcs.push(joined)
  await until(() => connected(joined), 'the link to connect')
  await until(() => joined.titles().length >= 1, 'the library on the computer')
  const kept = joined.titles()
  const files = fs.readdirSync(joined.root, {recursive: true}).filter((name) => String(name).endsWith('.wav')).length

  const state = await joined.mode.disconnect()
  assert.equal(state.connection, undefined)
  assert.equal(state.status.state, 'idle')
  assert.equal(fs.existsSync(path.join(joined.deviceDir, 'server.json')), false, 'the sign-in is forgotten')
  assert.deepEqual(joined.titles(), kept, 'the library stays')
  assert.equal(fs.readdirSync(joined.root, {recursive: true}).filter((name) => String(name).endsWith('.wav')).length, files, 'the files stay')

  await webSong(77)
  await delay(1500)
  assert.deepEqual(joined.titles(), kept, 'nothing arrives after leaving')
  // and a restart does not bring the link back
  await joined.stop()
  const later = await joined.boot()
  pcs.push(later)
  assert.equal(later.mode.state().connection, undefined)
  assert.deepEqual(later.titles(), kept)
})

test("a library that is one person's is never combined into another person's library", async () => {
  await webSong(91)
  const pc = await newPc(stack.root, 'shared-pc')
  pcs.push(pc)
  await pc.mode.connect(credentials())
  await until(() => pc.relaunches === 1, 'the join to finish')
  await pc.stop()
  const bobs = await pc.boot()
  pcs.push(bobs)
  await until(() => connected(bobs), 'the link to connect')
  await until(() => bobs.titles().length >= 1, 'Bob\'s library on the computer')
  const kept = bobs.titles()
  await bobs.mode.disconnect()
  const combines = bobs.combines.length

  await assert.rejects(bobs.mode.connect({url: stack.url, person: stack.owner.name, password: stack.owner.password}), /Bob's on this server/)
  assert.equal(bobs.mode.state().connection, undefined, 'the owner is not left signed in')
  assert.equal(bobs.combines.length, combines, 'no combine was started')
  assert.deepEqual(bobs.titles(), kept, 'Bob\'s library stays as it is')
  // Bob himself still gets back in
  await bobs.mode.connect(credentials())
  await until(() => connected(bobs), 'Bob\'s link to resume')
})
