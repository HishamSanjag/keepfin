// A download requested while the server's answer is lost on the network: the request arrived, the answer did not; the computer asks by request
// id and there is exactly one job (spec section 3 and 5).
import assert from 'node:assert/strict'
import http from 'node:http'
import type {AddressInfo} from 'node:net'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {StudioEngine} from '../../packages/engine/engine/index.js'
import {FakeEngine} from '../../packages/engine/fake-engine.js'
import {ServerClient, enrollDevice} from '../../packages/engine/server/serverClient.js'
import {ServerJobs} from '../../packages/engine/server/serverJobs.js'
import type {Snapshot} from '../../packages/shared/contracts.js'
import {startStack, type Stack} from './stackKit.js'

const fake = new FakeEngine()
const proto = StudioEngine.prototype as unknown as {inspect: unknown; download: unknown}
const real = {inspect: proto.inspect, download: proto.download}
let stack: Stack
let proxy: http.Server
let dropped = 0
let dropNext = true
before(async () => {
  proto.inspect = (url: string, ctx: never) => fake.inspect(url, ctx)
  proto.download = (task: never, ctx: never, events: never) => fake.download(task, ctx, events)
  stack = await startStack()
  // forwards everything; the first answer to a job request is cut off after the server has handled it
  proxy = http.createServer((req, res) => {
    const upstream = http.request(stack.url + req.url, {method: req.method, headers: req.headers}, (answer) => {
      if (dropNext && req.method === 'POST' && req.url?.includes('/jobs')) {
        dropNext = false
        dropped++
        answer.resume()
        req.socket.destroy()
        return
      }
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
})
after(async () => {
  proto.inspect = real.inspect
  proto.download = real.download
  proxy.closeAllConnections()
  proxy.close()
  await stack.close()
})

test('the answer to a download request is lost on the network: the request id is asked about and there is exactly one job', async () => {
  const device = await enrollDevice(stack.url, {name: 'Lossy PC', platform: 'windows', person: stack.bob.name, password: stack.bob.password})
  const client = new ServerClient(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, device.token)
  const jobs = await ServerJobs.open({file: path.join(stack.root, 'lossy-jobs.json'), client, reachable: () => true, serverName: 'Server', changed: () => undefined, pollMs: 50})
  await jobs.send({url: 'https://video.example/watch?v=lost', format: {type: 'video', codec: 'auto', container: 'mp4', maxHeight: 1080}} as never)
  for (let i = 0; i < 200 && !dropped; i++) await delay(50)
  assert.equal(dropped, 1, 'the answer was really cut off')
  await jobs.resume()
  const deadline = Date.now() + 25_000
  while (Date.now() < deadline && jobs.rows()[0]?.state !== 'completed') await delay(50)
  assert.equal(jobs.rows()[0]?.state, 'completed')
  const state = (await stack.host.handle({op: 'state'}, {personId: stack.bob.id, role: 'person'})) as Snapshot
  assert.equal(state.jobs.filter((job) => job.url.endsWith('v=lost')).length, 1, 'exactly one job on the server')
  jobs.close()
  client.close()
})
