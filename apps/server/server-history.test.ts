// Downloads as normal rows and a download history the same on every device (FILES-AND-PLACES section 7): the server's job view has what a
// row needs, pause, cancel and retry act on the server, each person's history is theirs alone, and removing a record removes it everywhere.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine, finishImmediately, hangUntilAborted} from '../../packages/engine/fake-engine.js'
import {PeerHttpError} from '../../packages/engine/net/client.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import type {RemoteJobView} from '../../packages/engine/manager.js'
import type {DownloadRecord} from '../../packages/shared/devices.js'
import {startStack, type Stack} from './stackKit.js'

const fake = new FakeEngine()
const proto = StudioEngine.prototype as unknown as {inspect: unknown; download: unknown}
const real = {inspect: proto.inspect, download: proto.download}
let stack: Stack
before(async () => {
  proto.inspect = (url: string, ctx: never) => fake.inspect(url, ctx)
  proto.download = (task: never, ctx: never, events: never) => fake.download(task, ctx, events)
  stack = await startStack()
})
after(async () => {
  proto.inspect = real.inspect
  proto.download = real.download
  await stack.close()
})

const video = {type: 'video', codec: 'auto', container: 'mp4', maxHeight: 1080}
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 20_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(30)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const clientOf = async (who: {name: string; password: string}, name: string, platform = 'windows') =>
  new ServerClient(stack.url, (await enrollDevice(stack.url, {name, platform, person: who.name, password: who.password})).token)
type Answer = {view?: RemoteJobView}
const viewOf = async (client: ServerClient, requestId: string) => (await client.json<Answer>('GET', `/v1/jobs/by-request/${requestId}`)).view
const record = (id: string, patch: Partial<DownloadRecord> = {}): DownloadRecord => ({id, url: `https://video.example/${id}`, title: `Title ${id}`, state: 'completed', where: 'device', ranOn: 'x', finishedAt: Date.now(), ...patch})
const history = (client: ServerClient, since = 0) => client.json<{cursor: number; records: (DownloadRecord & {removed?: boolean})[]}>('GET', `/v1/history?since=${since}`)

test('a server job shows what a normal row needs, and its record reaches the history of its person only', async () => {
  fake.script = finishImmediately
  const pc = await clientOf(stack.bob, 'Bob PC')
  const requestId = randomUUID()
  const sent = await pc.json<Answer>('POST', '/v1/jobs', {json: {requestId, url: 'https://video.example/watch?v=h1', format: video}})
  assert.ok(sent.view)
  await until(async () => (await viewOf(pc, requestId))?.state === 'completed', 'the job to finish')
  const view = (await viewOf(pc, requestId))!
  assert.equal(view.title, 'A video')
  assert.equal(view.kind, 'video')
  assert.equal(view.provider, 'Example')
  assert.equal(view.url, 'https://video.example/watch?v=h1')
  assert.ok(view.finishedAt)
  assert.ok(view.itemId === undefined || typeof view.itemId === 'string')

  await until(async () => (await history(pc)).records.some((r) => r.id === requestId), 'the server to record it in the history')
  const mine = (await history(pc)).records.find((r) => r.id === requestId) as DownloadRecord
  assert.equal(mine.where, 'server')
  assert.equal(mine.ranOn, 'your server')
  assert.equal(mine.state, 'completed')
  assert.equal(mine.title, 'A video')

  // the owner never sees Bob's download
  const owner = await clientOf(stack.owner, 'Owner PC')
  assert.equal((await history(owner)).records.some((r) => r.id === requestId), false)
  // a second device of Bob does
  const phone = await clientOf(stack.bob, 'Bob phone', 'android')
  assert.equal((await history(phone)).records.some((r) => r.id === requestId), true)
  // a job without a picture has none to serve
  await assert.rejects(pc.json('GET', `/v1/jobs/${requestId}/picture`), (error: PeerHttpError) => error.status === 404)
  // nobody else can reach the job
  await assert.rejects(owner.json('POST', `/v1/jobs/${requestId}/cancel`), (error: PeerHttpError) => error.status === 404)
})

test('pause, resume and cancel act on the server; retry runs it again and the record follows the state', async () => {
  let started = 0
  fake.script = hangUntilAborted(() => void started++)
  const pc = await clientOf(stack.bob, 'Bob PC 2')
  const requestId = randomUUID()
  await pc.json('POST', '/v1/jobs', {json: {requestId, url: 'https://video.example/watch?v=h2', format: video}})
  await until(() => started > 0, 'the download to start')
  await pc.json('POST', `/v1/jobs/${requestId}/pause`)
  await until(async () => (await viewOf(pc, requestId))?.state === 'paused', 'the job to pause')
  await pc.json('POST', `/v1/jobs/${requestId}/resume`)
  await until(async () => ['queued', 'preparing', 'downloading'].includes((await viewOf(pc, requestId))?.state ?? ''), 'the job to run again')
  await pc.json('POST', `/v1/jobs/${requestId}/cancel`)
  await until(async () => (await viewOf(pc, requestId))?.state === 'cancelled', 'the job to be cancelled')
  await until(async () => (await history(pc)).records.some((r) => r.id === requestId && r.state === 'cancelled'), 'the cancelled record')

  fake.script = finishImmediately
  await pc.json('POST', `/v1/jobs/${requestId}/retry`)
  await until(async () => (await viewOf(pc, requestId))?.state === 'completed', 'the retried job to finish')
  await until(async () => (await history(pc)).records.some((r) => r.id === requestId && r.state === 'completed'), 'the record to say completed')
  await assert.rejects(pc.json('POST', `/v1/jobs/${randomUUID()}/cancel`), (error: PeerHttpError) => error.status === 404)
})

test('a device sends its own records once; an id sent again changes nothing; removing leaves a tombstone on every device', async () => {
  const pc = await clientOf(stack.bob, 'Bob PC 3')
  const phone = await clientOf(stack.bob, 'Bob phone 2', 'android')
  const id = `pc-${randomUUID()}`
  const first = await pc.json<{added: number; cursor: number}>('POST', '/v1/history', {json: {records: [record(id, {where: 'server', ranOn: 'liar'})]}})
  assert.equal(first.added, 1)
  const again = await pc.json<{added: number}>('POST', '/v1/history', {json: {records: [record(id, {title: 'Changed'})]}})
  assert.equal(again.added, 0)
  const seen = (await history(phone)).records.find((r) => r.id === id) as DownloadRecord
  assert.equal(seen.title, `Title ${id}`)
  assert.equal(seen.where, 'device', 'a device cannot write a record for the server')
  assert.equal(seen.ranOn, 'Bob PC 3', 'the device is who it was enrolled as')

  const cursor = (await history(phone)).cursor
  await phone.json('DELETE', `/v1/history/${encodeURIComponent(id)}`)
  const change = await history(pc, cursor)
  assert.deepEqual(change.records, [{id, removed: true}])
  // a late resend from the first device does not bring it back
  assert.equal((await pc.json<{added: number}>('POST', '/v1/history', {json: {records: [record(id)]}})).added, 0)
  assert.equal((await history(phone)).records.find((r) => r.id === id && !r.removed), undefined)

  // bad records are dropped, not stored
  const bad = await pc.json<{added: number}>('POST', '/v1/history', {json: {records: [{id: 'x y', url: 'u'}, record('ok-' + randomUUID(), {state: 'running' as never})]}})
  assert.equal(bad.added, 0)
  await assert.rejects(pc.json('POST', '/v1/history', {json: {records: 'no'}}), (error: PeerHttpError) => error.status === 400)
})
