// A library per person on a real host: what lands where, what each person's favorites and playlists are, the move of a server from
// before the split, and a restart that reloads everything from the per-person libraries.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {after, test} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import type {PersistedLibrary} from '../../packages/engine/library/index.js'
import {openKeepfinFolder, type KeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {LibrarySession} from '../../packages/engine/store/persistence.js'
import type {Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'

type Caller = {personId: string; role: 'owner' | 'person'}
const boss: Caller = {personId: 'boss', role: 'owner'}
const bob: Caller = {personId: 'bob', role: 'person'}
const carol: Caller = {personId: 'carol', role: 'person'}
const roots: string[] = []
after(() => {
  for (const root of roots) fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

/** A one-second silent 8 kHz WAV; the byte value makes each file different. */
function wav(fill: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + 8000, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(8000, 40)
  return Buffer.concat([header, Buffer.alloc(8000, fill)])
}

type Site = {root: string; config: string; media: string; registry: string; logs: string[]; host?: Host; people?: People}
const site = (): Site => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-libs-'))
  roots.push(root)
  const config = path.join(root, 'config')
  fs.mkdirSync(path.join(config, 'server'), {recursive: true})
  fs.mkdirSync(path.join(root, 'source'))
  return {root, config, media: path.join(root, 'media'), registry: path.join(config, 'server', 'libraries.json'), logs: []}
}

async function boot(s: Site, libraries: boolean): Promise<Host> {
  await ensureMediaFolder({config: s.config, media: s.media})
  s.people = new People({dir: path.join(s.config, 'people')})
  s.host = await startHost(serverPlatform({config: s.config, media: s.media, version: '1.0.0'}), () => {}, {
    primaryPersonId: () => 'boss',
    people: s.people,
    knownPerson: () => true,
    personName: (id) => id,
    log: (level, area, line) => void s.logs.push(`${level} ${area}: ${line}`),
    libraries: libraries ? {registryFile: s.registry} : undefined,
  })
  return s.host
}
const stop = async (s: Site) => {
  await s.host!.close()
  s.people!.closeAll()
}

const state = async (s: Site, who: Caller) => (await s.host!.handle({op: 'state'}, who)) as Snapshot
const library = async (s: Site, who: Caller) => (await s.host!.handle({op: 'libraryState'}, who)) as LibrarySnapshot
const titles = async (s: Site, who: Caller) => (await library(s, who)).items.map((item) => item.title).sort()
const itemOf = async (s: Site, who: Caller, title: string) => (await library(s, who)).items.find((item) => item.title === title)
const musicOf = async (s: Site, who: Caller) => (await state(s, who)).settings.library.spaces.find((space) => space.type === 'folder' && space.kind === 'music' && !space.from)!.id
const importBoss = async (s: Site) => {
  const file = path.join(s.root, 'source', 'boss.wav')
  fs.writeFileSync(file, wav(1))
  return ((await s.host!.handle({op: 'libraryImport', paths: [file], space: 'music', importMode: 'copy'}, boss)) as {added: string[]}).added[0]
}
const upload = async (s: Site, who: Caller, name: string, fill: number) => {
  const file = path.join(s.root, 'source', name)
  fs.writeFileSync(file, wav(fill))
  return (await s.host!.importUploaded(await musicOf(s, who), file, '', who)).added[0]
}
const favorite = (s: Site, who: Caller, id: string, on: boolean) => s.host!.handle({op: 'libraryFavorite', ids: [id], favorite: on}, who)
const playlistsOf = async (s: Site, who: Caller) => (await library(s, who)).collections.filter((list) => list.kind === 'own').map((list) => list.name).sort()

/** What a person's own library holds, read straight from its records once the host is closed. */
async function stored(s: Site, personId: string): Promise<PersistedLibrary> {
  const record = (JSON.parse(fs.readFileSync(s.registry, 'utf8')) as {libraries: Record<string, {libraryId: string; replicaId: string; actorId: string; records: string}>}).libraries[personId]
  const opened = await openKeepfinFolder(s.media)
  assert.ok(opened.ok)
  const folder: KeepfinFolder = {root: s.media, format: opened.folder.format, createdAt: opened.folder.createdAt, libraryId: record.libraryId, replicaId: record.replicaId, records: record.records}
  const session = await LibrarySession.open(folder, record.actorId, {deviceDir: s.config, newId: randomUUID, now: Date.now})
  try {
    return await session.load()
  } finally {
    await session.close()
  }
}

test('a member\'s upload lands in a library of their own; favorites and playlists are each person\'s', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  await s.host!.welcome('carol')
  const mine = await upload(s, bob, 'bob.wav', 2)
  await importBoss(s)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, bob), access: {everyone: 'view'}}, bob)
  assert.deepEqual(await titles(s, boss), ['bob', 'boss'], 'the owner sees what is shared with them')
  assert.deepEqual(await titles(s, carol), ['bob'])

  // (b) the owner's favorite on a shared item is the owner's own; the member's is theirs
  await favorite(s, boss, mine, true)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, undefined, 'the owner did not favorite it for Bob')
  await favorite(s, bob, mine, true)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, carol, 'bob'))!.favorite, undefined)
  await favorite(s, boss, mine, false)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true, 'taking the owner\'s favorite away leaves Bob\'s')
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, undefined)
  await favorite(s, boss, mine, true)

  // (c) a member's own playlist is theirs alone
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine]}}, bob)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Boss list', itemIds: []}}, boss)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
  assert.deepEqual(await playlistsOf(s, carol), [])

  await stop(s)

  // (a) the member's item is stored in the member's own library, the owner's is not there
  const registry = JSON.parse(fs.readFileSync(s.registry, 'utf8')) as {libraries: Record<string, {records: string}>}
  assert.deepEqual(Object.keys(registry.libraries).sort(), ['bob', 'carol'])
  assert.equal(fs.existsSync(path.join(s.media, '.keepfin', registry.libraries.bob.records)), true)
  const bobs = await stored(s, 'bob')
  assert.deepEqual(bobs.items.map((item) => item.title), ['bob'])
  assert.equal(bobs.items[0].favorite, true, 'the favorite stored there is Bob\'s')
  assert.deepEqual(bobs.collections.filter((list) => list.kind === 'own').map((list) => list.name), ['Bob list'])
  assert.deepEqual((await stored(s, 'carol')).items, [])
  assert.ok(s.logs.some((line) => line.startsWith('info library: library created for "bob"')))

  // (e) a restart reloads everything from the per-person libraries
  await boot(s, true)
  assert.deepEqual(await titles(s, boss), ['bob', 'boss'])
  assert.deepEqual(await titles(s, bob), ['bob'])
  assert.deepEqual(await titles(s, carol), ['bob'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, carol, 'bob'))!.favorite, undefined)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
  assert.deepEqual(await playlistsOf(s, carol), [])
  assert.ok(!s.logs.some((line) => line.includes('moved')), 'nothing needed moving')
  await stop(s)
})

test('a server from before the split is moved on start, items and favorites kept', async () => {
  const s = site()
  await boot(s, false)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  const owners = await importBoss(s)
  await favorite(s, bob, mine, true)
  await favorite(s, boss, owners, true)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine]}}, bob)
  await stop(s)
  assert.equal(fs.existsSync(s.registry), false, 'no registry before the split')

  await boot(s, true)
  assert.ok(s.logs.some((line) => /^info library: moved 1 items, \d+ collections, \d+ spaces to their owners' libraries$/.test(line)), s.logs.join('\n'))
  assert.deepEqual(await titles(s, bob), ['bob'])
  assert.deepEqual(await titles(s, boss), ['boss'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true, 'Bob\'s favorite is kept')
  assert.equal((await itemOf(s, boss, 'boss'))!.favorite, true, 'the owner\'s favorite is kept')
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  await stop(s)
  assert.deepEqual((await stored(s, 'bob')).items.map((item) => item.title), ['bob'])

  // started again: it is where it belongs, nothing more to move
  s.logs.length = 0
  await boot(s, true)
  assert.deepEqual(await titles(s, bob), ['bob'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true)
  assert.ok(!s.logs.some((line) => line.includes('moved')))
  await stop(s)
})
