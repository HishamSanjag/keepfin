// A download this PC asked the server for is the same Job as the one the server's own queue gives that person's browser (the Windows app
// draws it as a normal row): same title, quality, kind, provider, status, sizes, percent and library item; the picture comes as a data: URL.
import assert from 'node:assert/strict'
import http from 'node:http'
import type {AddressInfo} from 'node:net'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine, finishImmediately} from '../../packages/engine/fake-engine.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import {ServerJobs} from '../../packages/engine/server/serverJobs.js'
import type {Snapshot} from '../../packages/shared/contracts.js'
import {serverJobOf} from '../../packages/ui/serverJobModel.js'
import {startStack, type Stack} from './stackKit.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const fake = new FakeEngine()
const proto = StudioEngine.prototype as unknown as {inspect: (url: string, ctx: never) => Promise<{type: string; media?: Record<string, unknown>}>; download: unknown}
const real = {inspect: proto.inspect, download: proto.download}
let stack: Stack
let pictures: http.Server
before(async () => {
  pictures = http.createServer((_req, res) => res.writeHead(200, {'content-type': 'image/png'}).end(PNG))
  await new Promise<void>((resolve) => pictures.listen(0, '127.0.0.1', resolve))
  const art = `http://127.0.0.1:${(pictures.address() as AddressInfo).port}/cover.png`
  proto.inspect = async (url: string, ctx: never) => {
    const found = await fake.inspect(url, ctx)
    return found.type === 'media' && found.media ? ({...found, media: {...found.media, thumbnail: art}} as typeof found) : found
  }
  proto.download = (task: never, ctx: never, events: never) => fake.download(task, ctx, events)
  stack = await startStack()
})
after(async () => {
  proto.inspect = real.inspect
  proto.download = real.download
  await stack.close()
  pictures.close()
})

test('the server download the PC shows has the same data as the server\'s own job, and its picture is a data: URL', async () => {
  fake.script = finishImmediately
  const device = await enrollDevice(stack.url, {name: 'same-pc', platform: 'windows', person: stack.bob.name, password: stack.bob.password})
  const client = new ServerClient(stack.url, device.token)
  const jobs = await ServerJobs.open({file: path.join(stack.root, 'same-jobs.json'), client, reachable: () => true, serverName: 'Your Keepfin Server', changed: () => undefined, pollMs: 40, deviceName: 'same-pc'})
  const url = 'https://video.example/watch?v=same1'
  await jobs.send({url, format: {type: 'video', codec: 'auto', container: 'mp4', maxHeight: 1080}})
  const end = Date.now() + 20_000
  while (Date.now() < end && jobs.rows()[0]?.state !== 'completed') await delay(30)
  const row = jobs.rows()[0]
  assert.equal(row.state, 'completed')
  assert.ok(row.job, 'the server sent the whole job')

  const own = ((await stack.host.handle({op: 'state'}, {personId: stack.bob.id, role: 'person'})) as Snapshot).jobs.find((job) => job.url === url)!
  const mine = serverJobOf(row)
  for (const key of ['title', 'label', 'kind', 'provider', 'status', 'percent', 'totalBytes', 'expectedSize', 'fileSize', 'uploader', 'duration', 'completedAt'] as const) {
    assert.deepEqual(mine[key], own[key], `${key} is the same on the PC and in the server's own queue`)
  }
  assert.equal(mine.status, 'completed')
  assert.equal(mine.runsOn, 'server')
  assert.ok(mine.id.startsWith('server:'))
  assert.equal(mine.itemId, row.itemId)
  assert.ok(own.thumbnail, 'the server job has a picture')
  assert.ok(row.picture, 'the PC is told there is a picture')
  assert.match((await jobs.picture(row.requestId)) ?? '', /^data:image\/png;base64,/)
  jobs.close()
})
