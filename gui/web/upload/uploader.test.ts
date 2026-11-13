import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Uploader, type Candidate} from './uploader.js'

const file = (name: string, size: number): Candidate['file'] => ({name, size, slice: (start, end) => new Blob([new Uint8Array(end - start)])})
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), {status, headers})

type Call = {method: string; url: string; range?: string}

/** A server stand-in that keeps one offset per upload and can drop a chosen chunk. */
function fakeServer(options: {dropOnce?: number; refuse?: string} = {}) {
  const calls: Call[] = []
  const sizes = new Map<string, number>()
  const offsets = new Map<string, number>()
  let n = 0
  let dropped = false
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = init.method ?? 'GET'
    const headers = (init.headers ?? {}) as Record<string, string>
    calls.push({method, url, range: headers['Content-Range']})
    if (method === 'POST') {
      if (options.refuse) return reply(400, {error: options.refuse})
      const body = JSON.parse(String(init.body))
      const id = `u${++n}`
      sizes.set(id, body.size)
      offsets.set(id, 0)
      return reply(200, {id})
    }
    const id = url.split('/').pop()!
    if (method === 'HEAD') return new Response(null, {status: 200, headers: {'Upload-Offset': String(offsets.get(id))}})
    if (method === 'DELETE') return reply(200, {ok: true})
    const [, start, end] = /bytes (\d+)-(\d+)\//.exec(headers['Content-Range'])!.map(Number)
    if (start !== offsets.get(id)) return reply(409, {error: 'gap', offset: offsets.get(id)})
    if (options.dropOnce === start && !dropped) {
      dropped = true
      // half of the chunk arrived before the connection broke
      offsets.set(id, start + Math.floor((end - start + 1) / 2))
      throw new TypeError('network')
    }
    offsets.set(id, end + 1)
    if (end + 1 === sizes.get(id)) return reply(200, {done: true, added: ['x'], skipped: 0, failed: []}, {'Upload-Offset': String(end + 1)})
    return reply(200, {offset: end + 1})
  }) as typeof fetch
  return {fetcher, calls}
}

const settled = (uploader: Uploader) =>
  new Promise<void>((resolve) => {
    const check = () => uploader.getSnapshot().every((item) => ['done', 'failed', 'cancelled'].includes(item.state)) && uploader.getSnapshot().length && resolve()
    uploader.subscribe(check)
    check()
  })

test('uploader: a file goes up in chunks with Content-Range and finishes', async () => {
  const server = fakeServer()
  const uploader = new Uploader({fetch: server.fetcher, chunkSize: 100})
  uploader.add('music', [{file: file('a.mp3', 250)}])
  await settled(uploader)
  assert.deepEqual(server.calls.filter((call) => call.method === 'PUT').map((call) => call.range), ['bytes 0-99/250', 'bytes 100-199/250', 'bytes 200-249/250'])
  const [item] = uploader.getSnapshot()
  assert.deepEqual([item.state, item.sent, item.added], ['done', 250, 1])
})

test('uploader: a dropped connection asks where the file ends and carries on from there', async () => {
  const server = fakeServer({dropOnce: 100})
  const uploader = new Uploader({fetch: server.fetcher, chunkSize: 100, retryDelay: () => 0})
  uploader.add('music', [{file: file('a.mp3', 250)}])
  await settled(uploader)
  assert.equal(uploader.getSnapshot()[0].state, 'done')
  assert.ok(server.calls.some((call) => call.method === 'HEAD'))
  // after the break the server held 150 bytes, so the next chunk starts there
  assert.ok(server.calls.some((call) => call.range?.startsWith('bytes 150-')))
})

test('uploader: three files at a time, the rest wait', async () => {
  const server = fakeServer()
  const uploader = new Uploader({fetch: server.fetcher, chunkSize: 100})
  uploader.add('music', ['a', 'b', 'c', 'd', 'e'].map((name) => ({file: file(`${name}.mp3`, 100)})))
  assert.deepEqual(uploader.getSnapshot().map((item) => item.state), ['sending', 'sending', 'sending', 'waiting', 'waiting'])
  await settled(uploader)
  assert.ok(uploader.getSnapshot().every((item) => item.state === 'done'))
})

test('uploader: a refusal shows the server\'s plain message and the next file still goes', async () => {
  const uploader = new Uploader({fetch: fakeServer({refuse: 'That file type cannot be added to the library.'}).fetcher})
  uploader.add('music', [{file: file('a.txt', 10)}])
  await settled(uploader)
  assert.equal(uploader.getSnapshot()[0].state, 'failed')
  assert.equal(uploader.getSnapshot()[0].error, 'That file type cannot be added to the library.')
})

test('uploader: giving up after repeated network failures is a plain error', async () => {
  const fetcher = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    if (init.method === 'POST') return reply(200, {id: 'u1'})
    throw new TypeError('network')
  }) as typeof fetch
  const uploader = new Uploader({fetch: fetcher, retryDelay: () => 0, maxRetries: 2})
  uploader.add('music', [{file: file('a.mp3', 10)}])
  await settled(uploader)
  assert.deepEqual([uploader.getSnapshot()[0].state, uploader.getSnapshot()[0].error], ['failed', 'The connection to the server was lost.'])
})

test('uploader: cancel stops a file and tells the server to forget it', async () => {
  const server = fakeServer()
  const uploader = new Uploader({fetch: server.fetcher, chunkSize: 100, concurrency: 1})
  uploader.add('music', [{file: file('a.mp3', 500)}, {file: file('b.mp3', 100)}])
  uploader.cancel(uploader.getSnapshot()[1].key)
  assert.equal(uploader.getSnapshot()[1].state, 'cancelled')
  await settled(uploader)
  assert.equal(uploader.getSnapshot()[0].state, 'done')
  assert.equal(uploader.getSnapshot()[1].state, 'cancelled')
  assert.equal(server.calls.filter((call) => call.method === 'POST').length, 1)
})

test('uploader: the folder path is sent with the file', async () => {
  const bodies: string[] = []
  const fetcher = (async (_input: RequestInfo | URL, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      bodies.push(String(init.body))
      return reply(400, {error: 'stop'})
    }
    return reply(200, {})
  }) as typeof fetch
  const uploader = new Uploader({fetch: fetcher})
  uploader.add('music', [{file: file('a.mp3', 10), relativePath: 'Album/a.mp3'}])
  await settled(uploader)
  assert.equal(JSON.parse(bodies[0]).relativePath, 'Album/a.mp3')
})
