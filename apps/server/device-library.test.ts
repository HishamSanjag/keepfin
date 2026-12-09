// Apps sync a person's library with the real server stack: what a device adds shows up in the person's web view, and what the person
// adds on the web (with its file) reaches the device; a removed person's devices stop.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {netLibraryFor} from '../../packages/engine/net/storeLibrary.js'
import {ServerAccount} from '../../packages/engine/server/serverAccount.js'
import {ServerFiles} from '../../packages/engine/server/serverFiles.js'
import {ServerLink} from '../../packages/engine/server/serverLink.js'
import type {KeepfinStore} from '../../packages/engine/store/store.js'
import type {Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {wav} from './librariesKit.js'
import {ownOf} from './filesKit.js'
import {openDeviceStore, startStack, type Stack} from './stackKit.js'

const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}
const until = async (check: () => boolean | Promise<boolean>, what: string, ms = 20_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(30)
  }
  assert.fail(`timed out waiting for ${what}`)
}

let stack: Stack
const stores: KeepfinStore[] = []
before(async () => void (stack = await startStack()))
after(async () => {
  for (const store of stores) await store.close().catch(() => undefined)
  await stack.close()
})

test('a device of a member syncs their library both ways, files included', async () => {
  const bob = {personId: stack.bob.id, role: 'person' as const}
  const web = async () => ((await stack.host.handle({op: 'libraryState'}, bob)) as LibrarySnapshot).items
  const account = new ServerAccount({dir: path.join(stack.root, 'app'), box})
  const connection = await account.connect(stack.url, 'Bob PC', stack.bob.name, stack.bob.password)
  const client = (await account.client())!
  const root = path.join(stack.root, 'pc', 'Keepfin')
  const store = await openDeviceStore(root, connection.libraryId, path.join(stack.root, 'pc-state'))
  stores.push(store)
  const lib = netLibraryFor(store, {libraryId: connection.libraryId, name: 'Bob', root})
  const files = new ServerFiles({client, lib, store, ...(await ownOf(root, path.join(stack.root, 'pc-state'), store))})
  const link = new ServerLink({client, library: () => lib, serverId: connection.serverId, afterPass: async (signal) => ({pending: (await files.run(signal)).pending}), backoffMinMs: 50, backoffMaxMs: 200})
  link.start()
  try {
    await until(() => store.views().spaces.length > 0, 'the spaces on the device')
    const space = store.views().spaces.find((row) => row.fields.kind === 'music')!
    const {legacyId: _legacy, ...fields} = space.fields
    // a change to the spaces makes the server's session read them again (it reads them only when they change from outside)
    await store.apply([{kind: 'space.add', body: {space: '00000000-0000-4000-8000-0000000000a1', fields: {...fields, name: 'Extra', folder: `${String(space.fields.folder)}-extra`, order: 9}}}])
    await delay(1500)
    // device to web: the item, its place in the person's music space and its file
    const bytes = wav(3)
    const rel = `${String(space.fields.folder)}/from-pc.wav`
    fs.mkdirSync(path.dirname(path.join(root, rel)), {recursive: true})
    fs.writeFileSync(path.join(root, rel), bytes)
    const id = '00000000-0000-4000-8000-000000000001'
    await store.apply([
      {kind: 'item.add', body: {item: id, fields: {media: 'audio', title: 'From the PC', space: space.id}}},
      {kind: 'item.place', body: {item: id, place: '00000000-0000-4000-8000-000000000900', path: rel}},
      {kind: 'item.revise', body: {item: id, content: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, size: bytes.length, parents: []}},
    ])
    await until(async () => (await web()).some((item) => item.title === 'From the PC'), 'the device item in the web view')
    // the file follows the library change: it is uploaded after the sync pass that carried the item
    await until(() => fs.existsSync(path.join(stack.media, 'people', stack.bob.id, rel)), 'its file on the server, in his own folder')
    const owner = (await stack.host.handle({op: 'libraryState'}, {personId: stack.owner.id, role: 'owner'})) as LibrarySnapshot
    assert.ok(!owner.items.some((item) => item.title === 'From the PC'), 'the owner does not get it')

    // web to device, with its file
    const file = path.join(stack.root, 'upload.wav')
    fs.writeFileSync(file, wav(7))
    const music = ((await stack.host.handle({op: 'state'}, bob)) as Snapshot).settings.library.spaces.find((entry) => entry.type === 'folder' && entry.kind === 'music' && !entry.from)!.id
    await stack.host.importUploaded(music, file, '', bob)
    await until(() => store.views().items.length >= 2, 'the web item on the device')
    // the server records the new file's content a moment later and sends its change notice a second after that (not the desktop's 30 s idle),
    // so the device is told without asking
    await until(() => fs.readdirSync(root, {recursive: true}).some((name) => String(name).endsWith('upload.wav')), 'the uploaded file on the device', 12_000)
  } finally {
    await link.stop()
    client.close()
  }
})
