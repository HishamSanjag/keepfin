// A space a member's device made arrives in that member's library and stays there: the server records them as its owner (so sharing
// works), and the files of its items land in <media>/people/<id>/<the space's folder>, never in the first owner's area.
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

test('a space made on a member\'s device stays in their library, is theirs, and its files land in their own folder', async () => {
  const bob = {personId: stack.bob.id, role: 'person' as const}
  const boss = {personId: stack.owner.id, role: 'owner' as const}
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
    const music = store.views().spaces.find((row) => row.fields.kind === 'music')!
    assert.equal(music.fields.folder, 'Music', 'the device sees his folder as its own root: Music, not people/<id>/Music')
    const {legacyId: _legacy, ...fields} = music.fields
    const extra = '00000000-0000-4000-8000-0000000000b2'
    await store.apply([{kind: 'space.add', body: {space: extra, fields: {...fields, name: 'Extra', folder: 'Extra-dir', order: 9}}}])
    const spacesOf = async () => ((await stack.host.handle({op: 'state'}, bob)) as Snapshot).settings.library.spaces
    await until(async () => (await spacesOf()).some((space) => space.id === extra), 'the new space on the server')
    const access = JSON.parse(fs.readFileSync(path.join(stack.root, 'config', 'space-access.json'), 'utf8')) as {spaces: Record<string, {owner?: string}>}
    assert.equal(access.spaces[extra]?.owner, stack.bob.id, 'recorded as his, so he can share it')
    const bossSpaces = ((await stack.host.handle({op: 'state'}, boss)) as Snapshot).settings.library.spaces
    assert.ok(!bossSpaces.some((space) => space.id === extra), 'the first owner does not get it')

    // an item in that space, with its file
    const bytes = wav(5)
    const rel = 'Extra-dir/e.wav'
    fs.mkdirSync(path.join(root, 'Extra-dir'), {recursive: true})
    fs.writeFileSync(path.join(root, rel), bytes)
    const id = '00000000-0000-4000-8000-000000000b01'
    await store.apply([
      {kind: 'item.add', body: {item: id, fields: {media: 'audio', title: 'In the extra space', space: extra}}},
      {kind: 'item.place', body: {item: id, place: '00000000-0000-4000-8000-000000000901', path: rel}},
      {kind: 'item.revise', body: {item: id, content: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, size: bytes.length, parents: []}},
    ])
    await until(async () => (await web()).some((item) => item.title === 'In the extra space'), 'the item in his web view')
    await until(() => fs.existsSync(path.join(stack.media, 'people', stack.bob.id, 'Extra-dir', 'e.wav')), 'its file in his own folder')
    assert.ok(!fs.existsSync(path.join(stack.media, 'Extra-dir')), 'nothing in the first owner\'s area')
    const owner = (await stack.host.handle({op: 'libraryState'}, boss)) as LibrarySnapshot
    assert.ok(!owner.items.some((item) => item.title === 'In the extra space'), 'the first owner does not list it')
  } finally {
    await link.stop()
    client.close()
  }
})

test('a space and an item in it made on a device in one pass show in the person\'s web view right after', async () => {
  const bob = {personId: stack.bob.id, role: 'person' as const}
  const web = async () => ((await stack.host.handle({op: 'libraryState'}, bob)) as LibrarySnapshot).items
  const account = new ServerAccount({dir: path.join(stack.root, 'app-one-pass'), box})
  const connection = await account.connect(stack.url, 'Bob PC 2', stack.bob.name, stack.bob.password)
  const client = (await account.client())!
  const root = path.join(stack.root, 'pc-one-pass', 'Keepfin')
  const store = await openDeviceStore(root, connection.libraryId, path.join(stack.root, 'pc-one-pass-state'))
  stores.push(store)
  const lib = netLibraryFor(store, {libraryId: connection.libraryId, name: 'Bob', root})
  const link = new ServerLink({client, library: () => lib, serverId: connection.serverId, backoffMinMs: 50, backoffMaxMs: 200})
  link.start()
  try {
    await until(() => store.views().spaces.length > 0, 'the spaces on the device')
    const music = store.views().spaces.find((row) => row.fields.kind === 'music')!
    const {legacyId: _legacy, ...fields} = music.fields
    const extra = '00000000-0000-4000-8000-0000000000c2'
    const id = '00000000-0000-4000-8000-000000000c01'
    await store.apply([
      {kind: 'space.add', body: {space: extra, fields: {...fields, name: 'Together', folder: 'Together-dir', order: 10}}},
      {kind: 'item.add', body: {item: id, fields: {media: 'audio', title: 'Made with its space', space: extra}}},
      {kind: 'item.place', body: {item: id, place: '00000000-0000-4000-8000-000000000902', path: 'Together-dir/t.wav'}},
    ])
    await until(async () => (await web()).some((item) => item.title === 'Made with its space'), 'the item in his web view')
  } finally {
    await link.stop()
    client.close()
  }
})

test('a space made on the web, then an item a device puts in it, show in the person\'s web view without another change', async () => {
  const bob = {personId: stack.bob.id, role: 'person' as const}
  const web = async () => ((await stack.host.handle({op: 'libraryState'}, bob)) as LibrarySnapshot).items
  const account = new ServerAccount({dir: path.join(stack.root, 'app-web-space'), box})
  const connection = await account.connect(stack.url, 'Bob PC 3', stack.bob.name, stack.bob.password)
  const client = (await account.client())!
  const root = path.join(stack.root, 'pc-web-space', 'Keepfin')
  const store = await openDeviceStore(root, connection.libraryId, path.join(stack.root, 'pc-web-space-state'))
  stores.push(store)
  const lib = netLibraryFor(store, {libraryId: connection.libraryId, name: 'Bob', root})
  const link = new ServerLink({client, library: () => lib, serverId: connection.serverId, backoffMinMs: 50, backoffMaxMs: 200})
  link.start()
  try {
    await until(() => store.views().spaces.length > 0, 'the spaces on the device')
    const before = new Set(((await stack.host.handle({op: 'state'}, bob)) as Snapshot).settings.library.spaces.map((space) => space.id))
    await stack.host.handle({op: 'spaceSave', spaceDef: {id: 'fresh', name: 'Fresh', kind: 'music', layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', folder: 'Fresh-dir'}}, bob)
    const made = ((await stack.host.handle({op: 'state'}, bob)) as Snapshot).settings.library.spaces.find((space) => !before.has(space.id) && space.name === 'Fresh')!
    assert.ok(made, 'the web made the space')
    await until(() => store.views().spaces.some((one) => one.fields.name === 'Fresh'), 'the new space on the device')
    const row = store.views().spaces.find((one) => one.fields.name === 'Fresh')!
    const id = '00000000-0000-4000-8000-000000000d01'
    await store.apply([
      {kind: 'item.add', body: {item: id, fields: {media: 'audio', title: 'In the web space', space: row.id}}},
      {kind: 'item.place', body: {item: id, place: '00000000-0000-4000-8000-000000000903', path: `${String(row.fields.folder)}/w.wav`}},
    ])
    await until(async () => (await web()).some((item) => item.title === 'In the web space'), 'the item in his web view')
  } finally {
    await link.stop()
    client.close()
  }
})