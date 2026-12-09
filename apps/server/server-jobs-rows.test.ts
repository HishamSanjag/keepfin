// The Windows side of downloads on the server (FILES-AND-PLACES section 7), against a real server: a server download is a normal row with
// where it is now (working, waiting for the server, coming to this PC, saved), its buttons act on the server, "Download on this PC instead"
// moves it here, and this PC's finished downloads reach the history every device shows.
import assert from 'node:assert/strict'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine, finishImmediately, hangUntilAborted} from '../../packages/engine/fake-engine.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import {ServerJobs, type Placement, type ServerDownload} from '../../packages/engine/server/serverJobs.js'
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

async function pcJobs(name: string, extra: Partial<Parameters<typeof ServerJobs.open>[0]> = {}) {
  const device = await enrollDevice(stack.url, {name, platform: 'windows', person: stack.bob.name, password: stack.bob.password})
  const client = new ServerClient(stack.url, device.token)
  let up = true
  const jobs = await ServerJobs.open({file: path.join(stack.root, `${name}-jobs.json`), client, reachable: () => up, serverName: 'Your Keepfin Server', changed: () => undefined, pollMs: 40, deviceName: name, ...extra})
  return {jobs, client, setUp: (value: boolean) => (up = value)}
}

test('a server download is a normal row: title, kind, provider and the stages down to saved', async () => {
  fake.script = finishImmediately
  let place: Placement | undefined
  const {jobs} = await pcJobs('rows-pc', {placement: () => place})
  await jobs.send({url: 'https://video.example/watch?v=r1', format: video})
  assert.equal(jobs.rows()[0].runsOn, 'server')
  await until(() => jobs.rows()[0].state === 'completed', 'the server to finish')
  const done = jobs.rows()[0]
  assert.equal(done.title, 'A video')
  assert.equal(done.kind, 'video')
  assert.equal(done.provider, 'Example')
  assert.equal(done.stage, 'saved', 'without a place for the file the row says saved')
  assert.ok(done.finishedAt)
  assert.equal(done.fileHere, undefined, 'the file is not known to be here yet')
  if (done.itemId) {
    place = {state: 'coming', percent: 40}
    assert.equal(jobs.rows()[0].stage, 'coming')
    assert.equal(jobs.rows()[0].comingPercent, 40)
    place = {state: 'here'}
    assert.equal(jobs.rows()[0].stage, 'saved')
    assert.equal(jobs.rows()[0].fileHere, true)
  }
  jobs.close()
})

test('Pause, Resume, Cancel and Retry on the row act on the server', async () => {
  let started = 0
  fake.script = hangUntilAborted(() => void started++)
  const {jobs} = await pcJobs('act-pc')
  await jobs.send({url: 'https://video.example/watch?v=r2', format: video})
  const id = () => jobs.rows()[0].requestId
  await until(() => started > 0, 'the download to start')
  await jobs.act(id(), 'pause')
  await until(() => jobs.rows()[0].state === 'paused', 'the row to say paused')
  await jobs.act(id(), 'resume')
  await jobs.act(id(), 'cancel')
  await until(() => jobs.rows()[0].state === 'cancelled', 'the row to say cancelled')
  fake.script = finishImmediately
  await jobs.act(id(), 'retry')
  await until(() => jobs.rows()[0].state === 'completed', 'the retried row to finish')
  jobs.close()
})

test('server gone mid-download: the row waits, and "Download on this PC instead" moves it here and drops the server\'s copy', async () => {
  let started = 0
  fake.script = hangUntilAborted(() => void started++)
  const here: ServerDownload[] = []
  const {jobs, setUp} = await pcJobs('wait-pc', {downloadHere: async (download) => void here.push(download)})
  await jobs.send({url: 'https://video.example/watch?v=r3', format: video})
  await until(() => started > 0, 'the download to start')
  const requestId = jobs.rows()[0].requestId
  setUp(false)
  assert.equal(jobs.rows()[0].stage, 'waiting')
  await assert.rejects(jobs.act(requestId, 'pause'), /cannot be reached/)
  await jobs.act(requestId, 'here')
  assert.equal(here.length, 1)
  assert.equal(here[0].url, 'https://video.example/watch?v=r3')
  assert.equal(jobs.rows().length, 0, 'the row is the local one now')
  // the server is back: its copy is cancelled
  setUp(true)
  await jobs.resume()
  const open = (await stack.host.handle({op: 'state'}, {personId: stack.bob.id, role: 'person'})) as {jobs: {url: string; status: string}[]}
  await until(async () => open.jobs.length >= 0 && ((await stack.host.handle({op: 'state'}, {personId: stack.bob.id, role: 'person'})) as typeof open).jobs.filter((job) => job.url.endsWith('v=r3')).every((job) => job.status === 'cancelled'), "the server's copy to be cancelled")
  jobs.close()
})

test('this PC\'s finished downloads reach the history every device shows, and removing one removes it everywhere', async () => {
  const a = await pcJobs('hist-a')
  const b = await pcJobs('hist-b')
  const now = Date.now()
  const local = (id: string, status: string, patch: Record<string, unknown> = {}) => ({id, url: `https://video.example/${id}`, title: `Local ${id}`, label: '1080p', status, createdAt: now + 1, startedAt: now + 1, completedAt: now + 2, fileSize: 1234, ...patch})
  await a.jobs.historyNote([local('l1', 'completed'), local('l2', 'failed', {error: 'No luck'}), local('l3', 'downloading', {completedAt: undefined}), local('old', 'completed', {completedAt: 5})])
  const fromB = await b.jobs.historyList()
  assert.deepEqual(fromB.filter((row) => row.id.startsWith('l')).map((row) => row.id).sort(), ['l1', 'l2'])
  const l1 = fromB.find((row) => row.id === 'l1')!
  assert.equal(l1.where, 'device')
  assert.equal(l1.ranOn, 'hist-a')
  assert.equal(l1.platform, 'windows')
  assert.equal(l1.mine, undefined)
  assert.equal((await a.jobs.historyList()).find((row) => row.id === 'l1')?.mine, true)
  // newest first
  assert.ok(fromB.every((row, i) => i === 0 || fromB[i - 1].finishedAt >= row.finishedAt))
  // sent once: noting the same job again does not add it twice
  await a.jobs.historyNote([local('l1', 'completed')])
  assert.equal((await b.jobs.historyList()).filter((row) => row.id === 'l1').length, 1)

  await b.jobs.historyRemove('l1')
  assert.equal((await b.jobs.historyList()).some((row) => row.id === 'l1'), false)
  assert.equal((await a.jobs.historyList()).some((row) => row.id === 'l1'), false, 'gone from the device that ran it too')
  a.jobs.close()
  b.jobs.close()
})
