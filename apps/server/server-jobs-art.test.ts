// A finished server download's thumbnail becomes the item's library picture (a real picture, never a stand-in cut from a video frame).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import type {AddressInfo} from 'node:net'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine, finishImmediately} from '../../packages/engine/fake-engine.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import {ServerJobs} from '../../packages/engine/server/serverJobs.js'
import {recordsPath} from '../../packages/engine/store/keepfinFolder.js'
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

test('a server download gets its thumbnail as the item picture, not a video frame', async () => {
  fake.script = finishImmediately
  const device = await enrollDevice(stack.url, {name: 'art-pc', platform: 'windows', person: stack.bob.name, password: stack.bob.password})
  const client = new ServerClient(stack.url, device.token)
  const jobs = await ServerJobs.open({file: path.join(stack.root, 'art-jobs.json'), client, reachable: () => true, serverName: 'Your Keepfin Server', changed: () => undefined, pollMs: 40, deviceName: 'art-pc'})
  await jobs.send({url: 'https://video.example/watch?v=art1', format: {type: 'video', codec: 'auto', container: 'mp4', maxHeight: 1080}})
  const end = Date.now() + 20_000
  while (Date.now() < end && !jobs.rows()[0]?.itemId) await delay(30)
  const itemId = jobs.rows()[0]?.itemId
  assert.ok(itemId, 'the download made a library item')
  const lib = await (stack.host as any).sync.source.libraryFor(stack.bob.id)
  const dir = path.join(recordsPath(lib.lib.root, lib.lib.records), 'art')
  const wanted = path.join(dir, `${itemId}.png`)
  while (Date.now() < end && !fs.existsSync(wanted)) await delay(50)
  assert.equal(fs.existsSync(wanted), true, 'the job thumbnail is the item picture')
  assert.equal(fs.readdirSync(dir).some((name) => name.includes('.frame.')), false, 'no stand-in frame beside it')

  // another device of the same person shows this download in its history: the picture comes to it too, not to another person
  const requestId = jobs.rows()[0].requestId
  const phone = await enrollDevice(stack.url, {name: 'art-phone', platform: 'android', person: stack.bob.name, password: stack.bob.password})
  const other = await ServerJobs.open({file: path.join(stack.root, 'art-phone-jobs.json'), client: new ServerClient(stack.url, phone.token), reachable: () => true, serverName: 'Your Keepfin Server', changed: () => undefined, deviceName: 'art-phone'})
  assert.match((await other.picture(requestId)) ?? '', /^data:image\/png;base64,/)
  const stranger = await enrollDevice(stack.url, {name: 'owner-pc', platform: 'windows', person: stack.owner.name, password: stack.owner.password})
  const theirs = await ServerJobs.open({file: path.join(stack.root, 'owner-jobs.json'), client: new ServerClient(stack.url, stranger.token), reachable: () => true, serverName: 'Your Keepfin Server', changed: () => undefined, deviceName: 'owner-pc'})
  assert.equal(await theirs.picture(requestId), undefined, "another person's download stays theirs")
  other.close()
  theirs.close()
  jobs.close()
})
