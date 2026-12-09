// The pictures of a person's library travel both ways over the real server stack: the routes, and the Windows side (serverArt.ts).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {recordsPath} from '../../packages/engine/store/keepfinFolder.js'
import {ServerAccount} from '../../packages/engine/server/serverAccount.js'
import {syncArt} from '../../packages/engine/server/serverArt.js'
import type {ServerClient} from '../../packages/engine/server/serverClient.js'
import {startStack, type Stack} from './stackKit.js'

const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}
const jpeg = (tag: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.from(tag)])

let stack: Stack
let client: ServerClient
let libraryId: string
let serverArt: string
before(async () => {
  stack = await startStack()
  const account = new ServerAccount({dir: path.join(stack.root, 'app'), box})
  const connection = await account.connect(stack.url, 'Bob PC', stack.bob.name, stack.bob.password)
  client = (await account.client())!
  libraryId = connection.libraryId
  const lib = await (stack.host as any).sync.source.libraryFor(stack.bob.id)
  serverArt = path.join(recordsPath(lib.lib.root, lib.lib.records), 'art')
})
after(async () => {
  client?.close()
  await stack.close()
})

const base = () => `/v1/libraries/${libraryId}/art`
const put = async (name: string, bytes: Buffer) => {
  const response = await client.request('PUT', `${base()}/${encodeURIComponent(name)}`, {body: bytes, contentLength: bytes.length})
  const chunks: Buffer[] = []
  for await (const chunk of response.res) chunks.push(chunk as Buffer)
  return response.status
}

test('the routes keep a picture, list it, serve it and refuse bad names, non-images and other libraries', async () => {
  assert.equal(await put('item-1.jpg', jpeg('one')), 200)
  assert.equal(await put('item-1.jpg', jpeg('one')), 200) // the same again is a no-op
  assert.equal(await put('..%2Fescape.jpg', jpeg('x')), 400)
  assert.equal(await put('not-a-picture.jpg', Buffer.from('this is plain text, not an image')), 422)
  assert.equal(fs.existsSync(path.join(serverArt, 'not-a-picture.jpg')), false)
  assert.equal(fs.readdirSync(serverArt).filter((name) => name.endsWith('.part')).length, 0)
  const list = await client.json<{art: {name: string; size: number}[]}>('GET', base())
  assert.deepEqual(list.art, [{name: 'item-1.jpg', size: jpeg('one').length}])
  const got = await client.request('GET', `${base()}/item-1.jpg`)
  const chunks: Buffer[] = []
  for await (const chunk of got.res) chunks.push(chunk as Buffer)
  assert.deepEqual(Buffer.concat(chunks), jpeg('one'))
  const other = await client.request('GET', `/v1/libraries/someone-else/art`)
  other.res.resume()
  assert.equal(other.status, 403)
})

test('syncArt sends what the server lacks and takes what this PC lacks, and a second pass moves nothing', async () => {
  fs.writeFileSync(path.join(serverArt, 'from-server.png'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.from('srv')]))
  const root = path.join(stack.root, 'pc', 'Keepfin')
  const local = path.join(root, '.keepfin', 'art')
  fs.mkdirSync(local, {recursive: true})
  fs.writeFileSync(path.join(local, 'from-pc.jpg'), jpeg('pc'))
  fs.writeFileSync(path.join(local, 'item-1.jpg'), jpeg('one'))
  const lines: string[] = []
  const first = await syncArt({client, libraryId, root, log: (line) => lines.push(line)})
  assert.deepEqual(first, {uploaded: 1, downloaded: 1, failed: 0, arrived: ['from-server']})
  assert.deepEqual(fs.readFileSync(path.join(serverArt, 'from-pc.jpg')), jpeg('pc'))
  assert.equal(fs.existsSync(path.join(local, 'from-server.png')), true)
  assert.equal(fs.readdirSync(local).filter((name) => name.endsWith('.part')).length, 0)
  assert.deepEqual(await syncArt({client, libraryId, root}), {uploaded: 0, downloaded: 0, failed: 0, arrived: []})
  assert.match(lines[0], /1 sent, 1 received/)
})

test('a stand-in frame on this PC is replaced by the real picture from the server, and a frame never goes up over a real picture', async () => {
  fs.writeFileSync(path.join(serverArt, 'movie-1.jpg'), jpeg('real'))
  const root = path.join(stack.root, 'pc-frame', 'Keepfin')
  const local = path.join(root, '.keepfin', 'art')
  fs.mkdirSync(local, {recursive: true})
  fs.writeFileSync(path.join(local, 'movie-1.frame.jpg'), jpeg('frame'))
  fs.writeFileSync(path.join(local, 'movie-2.frame.jpg'), jpeg('frame2'))
  const report = await syncArt({client, libraryId, root})
  assert.ok(report.arrived.includes('movie-1'), 'the item is reported as arrived')
  assert.deepEqual(fs.readFileSync(path.join(local, 'movie-1.jpg')), jpeg('real'))
  assert.equal(fs.existsSync(path.join(local, 'movie-1.frame.jpg')), false)
  assert.equal(fs.existsSync(path.join(serverArt, 'movie-1.frame.jpg')), false, 'the frame did not go up over the real picture')
  assert.deepEqual(fs.readFileSync(path.join(serverArt, 'movie-2.frame.jpg')), jpeg('frame2'), 'a frame with no real picture goes up')
  // the real picture arriving on the server later removes the stand-in there
  assert.equal(await put('movie-2.jpg', jpeg('real2')), 200)
  assert.equal(fs.existsSync(path.join(serverArt, 'movie-2.frame.jpg')), false)
  assert.equal(await put('movie-2.frame.jpg', jpeg('late-frame')), 200)
  assert.equal(fs.existsSync(path.join(serverArt, 'movie-2.frame.jpg')), false, 'a frame does not come back beside a real picture')
})
