// Downloads in server mode: a connected computer's download runs on the server as its person, once per request id, and its item and file
// come back through sync; an unreachable server or the "download here" setting means the computer downloads itself.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine} from '../../packages/engine/fake-engine.js'
import {PeerHttpError} from '../../packages/engine/net/client.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import {KeepStore} from '../../packages/engine/server/serverKeep.js'
import {ServerJobs} from '../../packages/engine/server/serverJobs.js'
import type {Snapshot} from '../../packages/shared/contracts.js'
import {wav} from './librariesKit.js'
import {newPc, type Pc} from './pcKit.js'
import {startStack, type Stack} from './stackKit.js'

const fake = new FakeEngine()
const proto = StudioEngine.prototype as unknown as {inspect: unknown; download: unknown}
const real = {inspect: proto.inspect, download: proto.download}
let limit: number | undefined
let stack: Stack
const pcs: Pc[] = []
before(async () => {
  // the server's queue runs on a scripted engine: nothing here touches the network
  proto.inspect = (url: string, ctx: never) => fake.inspect(url, ctx)
  proto.download = (task: never, ctx: never, events: never) => fake.download(task, ctx, events)
  stack = await startStack({limitOf: () => limit})
})
after(async () => {
  proto.inspect = real.inspect
  proto.download = real.download
  for (const pc of pcs) await pc.stop().catch(() => undefined)
  await stack.close()
})

const bob = () => ({personId: stack.bob.id, role: 'person' as const})
const jobsOf = async (who: {personId: string; role: 'owner' | 'person'}) => ((await stack.host.handle({op: 'state'}, who)) as Snapshot).jobs
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 25_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(30)
  }
  assert.fail(`timed out waiting for ${what}`)
}
const video = {type: 'video', codec: 'auto', container: 'mp4', maxHeight: 1080}

async function connectedPc(name: string): Promise<Pc> {
  const first = await newPc(stack.root, name)
  pcs.push(first)
  await first.mode.connect({url: stack.url, person: stack.bob.name, password: stack.bob.password})
  await until(() => first.relaunches === 1, 'the app to restart onto the server library')
  await first.stop()
  const pc = await first.boot()
  pcs.push(pc)
  await until(() => pc.mode.state().status.state === 'connected', 'the link to connect')
  return pc
}

test('a connected computer\'s download runs on the server as its person; the item and its file come back', async () => {
  const pc = await connectedPc('jobs-pc')
  assert.equal(await pc.mode.enqueueOnServer({url: 'https://video.example/watch?v=1', format: video}, false), true)
  assert.equal(pc.mode.jobRows().length, 1)
  assert.equal(pc.mode.jobRows()[0].deviceName, 'Your Keepfin Server')
  await until(() => pc.mode.jobRows()[0].state === 'completed', 'the row to show the server finished the job')

  const theirs = (await jobsOf(bob())).filter((job) => job.url === 'https://video.example/watch?v=1')
  assert.equal(theirs.length, 1, 'the job is on the server, in Bob\'s queue')
  assert.equal(theirs[0].owner, stack.bob.id, 'it is stamped as Bob\'s, not the owner\'s')
  assert.equal(fake.downloads.filter((task) => task.url.includes('watch?v=1')).length, 1)

  await until(() => (void pc.mode.handle('serverSyncNow', {}), pc.titles().includes('A video')), 'the finished item on the computer')
  await until(() => (void pc.mode.handle('serverSyncNow', {}), fs.readdirSync(pc.root, {recursive: true}).some((name) => String(name).endsWith('.mp4'))), 'its file on the computer')
  // the finished job's library item is recorded as downloaded here (the keep rules put those first in the automatic part)
  const item = pc.store.views().items.find((entry) => entry.fields.title === 'A video')!
  await until(async () => (await new KeepStore(pc.deviceDir, pc.library.libraryId).read()).downloadedHere.includes(item.id), 'the item in the downloaded-here list')
})

test('the same request id twice is one job; a timed-out request is asked about before it is sent again', async () => {
  const device = await enrollDevice(stack.url, {name: 'Raw PC', platform: 'windows', person: stack.bob.name, password: stack.bob.password})
  const client = new ServerClient(stack.url, device.token)
  const requestId = randomUUID()
  const body = {requestId, url: 'https://video.example/watch?v=2', format: video}
  const first = await client.json<{view?: unknown}>('POST', '/v1/jobs', {json: body})
  const second = await client.json<{view?: unknown}>('POST', '/v1/jobs', {json: body})
  assert.ok(first.view && second.view)
  assert.equal((await jobsOf(bob())).filter((job) => job.url.endsWith('v=2')).length, 1)
  await assert.rejects(client.json('POST', '/v1/jobs', {json: {...body, url: 'https://video.example/watch?v=other'}}), (error: PeerHttpError) => error.status === 409)
  const known = await client.json<{view?: unknown}>('GET', `/v1/jobs/by-request/${requestId}`)
  assert.ok(known.view)
  await assert.rejects(client.json('GET', `/v1/jobs/by-request/${randomUUID()}`), (error: PeerHttpError) => error.status === 404)

  // the answer to the first send is lost (the request arrived): the sender asks by id and never makes a second job
  const calls: string[] = []
  let lost = true
  const flaky = {
    json: async (method: string, p: string, options?: {json?: unknown; timeoutMs?: number}) => {
      calls.push(`${method} ${p.split('?')[0].replace(/[0-9a-f-]{36}/, ':id')}`)
      const answer = await client.json(method, p, options as never)
      if (method === 'POST' && lost) {
        lost = false
        throw new Error('The server stopped answering.')
      }
      return answer as never
    },
  }
  const jobs = await ServerJobs.open({file: path.join(stack.root, 'flaky-jobs.json'), client: flaky, reachable: () => true, serverName: 'Server', changed: () => undefined, pollMs: 50})
  await jobs.send({url: 'https://video.example/watch?v=3', format: video})
  await delay(100)
  await jobs.resume() // reconnected: the request is asked about first
  await until(() => jobs.rows()[0]?.state === 'completed', 'the row to finish')
  assert.equal((await jobsOf(bob())).filter((job) => job.url.endsWith('v=3')).length, 1)
  assert.ok(calls.includes('GET /v1/jobs/by-request/:id'), `it asked about the id: ${calls.join(' | ')}`)
  jobs.close()
  client.close()
})

test('when the server is not reachable, or the person chose this computer, nothing is sent', async () => {
  const idle = await ServerJobs.open({file: path.join(stack.root, 'idle-jobs.json'), client: {json: async () => assert.fail('no request expected')}, reachable: () => false, serverName: 'Server', changed: () => undefined})
  assert.equal(idle.usable(false), false)
  idle.close()
  const up = await ServerJobs.open({file: path.join(stack.root, 'up-jobs.json'), client: {json: async () => assert.fail('no request expected')}, reachable: () => true, serverName: 'Server', changed: () => undefined})
  assert.equal(up.usable(true), false, '"download here" keeps it on this computer')
  assert.equal(up.usable(false), true)
  up.close()
  const alone = await newPc(stack.root, 'not-connected')
  pcs.push(alone)
  assert.equal(await alone.mode.enqueueOnServer({url: 'https://video.example/watch?v=4', format: video}, false), false, 'a computer with no server downloads itself')
})

test('a member over their storage limit is refused with the server\'s words, shown in the row', async () => {
  const pc = await connectedPc('limit-pc')
  const file = path.join(stack.root, 'fill.wav')
  fs.writeFileSync(file, wav(5))
  const music = ((await stack.host.handle({op: 'state'}, bob())) as Snapshot).settings.library.spaces.find((space) => space.type === 'folder' && space.kind === 'music' && !space.from)!.id
  await stack.host.importUploaded(music, file, '', bob())
  limit = 10
  try {
    assert.equal(await pc.mode.enqueueOnServer({url: 'https://video.example/watch?v=5', format: video, space: music}, false), true)
    await until(() => pc.mode.jobRows().some((row) => row.url.endsWith('v=5') && row.state === 'refused'), 'the refusal in the row')
    const row = pc.mode.jobRows().find((r) => r.url.endsWith('v=5'))!
    assert.ok(row.error && row.error.length > 10, `a message: ${row.error}`)
    assert.equal((await jobsOf(bob())).filter((job) => job.url.endsWith('v=5')).length, 0)
  } finally {
    limit = undefined
  }
})

test('a collection goes to the server as one request per entry; each is its own job, and nothing is queued twice', async () => {
  const pc = await connectedPc('collection-pc')
  const entries = ['https://video.example/watch?v=c1', 'https://video.example/watch?v=c2', 'https://video.example/watch?v=c3']
  assert.equal(await pc.mode.enqueueOnServer(entries.map((url) => ({url, format: video})), false), true)
  assert.equal(pc.mode.jobRows().length, 3)
  assert.equal(new Set(pc.mode.jobRows().map((row) => row.requestId)).size, 3, 'a request id of its own each')
  await until(() => pc.mode.jobRows().every((row) => row.state === 'completed'), 'every entry to finish on the server')
  const theirs = (await jobsOf(bob())).filter((job) => /v=c[123]$/.test(job.url))
  assert.equal(theirs.length, 3)
  assert.ok(theirs.every((job) => job.owner === stack.bob.id))
})