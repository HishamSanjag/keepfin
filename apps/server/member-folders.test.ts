// A member's library is a Keepfin folder of its own at <media>/people/<id> (dev-docs/plans/SERVER-MODE-SPEC.md 1.1): new members get it
// from the start, a library from the first build (records in the media folder) moves once, and the first owner never lists their files.
import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {test} from 'node:test'
import {ensureRecordsTree, openKeepfinFolder, recordsPath} from '../../packages/engine/store/keepfinFolder.js'
import {LibrarySession} from '../../packages/engine/store/persistence.js'
import {boot, bob, boss, favorite, importBoss, itemOf, library, playlistsOf, registryOf, site, stop, stored, titles, upload, type Site} from './librariesKit.js'

const sha = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const textOf = (dir: string): string => {
  const out: string[] = []
  const walk = (at: string) => {
    for (const entry of fs.existsSync(at) ? fs.readdirSync(at, {withFileTypes: true}) : []) entry.isDirectory() ? walk(path.join(at, entry.name)) : out.push(fs.readFileSync(path.join(at, entry.name), 'latin1'))
  }
  walk(dir)
  return out.join('\n')
}

test('a new member gets a Keepfin folder of their own: records there, files and placements relative to it', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  await upload(s, bob, 'bob.wav', 2)
  await stop(s)
  const record = registryOf(s).libraries.bob
  assert.equal(record.root, 'people/bob')
  assert.equal(record.format, 2)
  assert.equal(record.records, '')
  const home = path.join(s.media, 'people', 'bob')
  assert.ok(fs.existsSync(path.join(home, '.keepfin', 'folder.json')), 'a Keepfin folder of his own')
  assert.ok(!fs.existsSync(path.join(s.media, '.keepfin', 'libraries', record.libraryId)), 'nothing of his in the media folder\'s records')
  assert.ok(fs.existsSync(path.join(home, 'Music', 'bob.wav')), 'the upload is in his Music folder')
  const ops = textOf(path.join(home, '.keepfin', 'ops'))
  assert.ok(ops.includes('Music/bob.wav'), 'the placement is relative to his folder')
  assert.ok(!ops.includes('people/bob'), 'and has no trace of the media folder')
  assert.deepEqual((await stored(s, 'bob')).items.map((item) => item.path), [path.join(home, 'Music', 'bob.wav')])
  assert.ok(s.logs.some((line) => line.startsWith('info library: library created for "bob"')))
})

/** Turns a member's library into what the first build wrote: records in the media folder, placements relative to the media folder. */
async function asFirstBuild(s: Site, personId: string): Promise<{libraryId: string}> {
  const registry = registryOf(s)
  const model = await stored(s, personId, true)
  const opened = await openKeepfinFolder(s.media)
  assert.ok(opened.ok)
  const libraryId = randomUUID()
  const old = {libraryId, replicaId: randomUUID(), actorId: randomUUID(), records: `libraries/${libraryId}`, createdAt: new Date().toISOString()}
  await ensureRecordsTree(recordsPath(s.media, old.records))
  const session = await LibrarySession.open({root: s.media, format: opened.folder.format, createdAt: opened.folder.createdAt, libraryId, replicaId: old.replicaId, records: old.records}, old.actorId, {deviceDir: s.config, newId: randomUUID, now: Date.now})
  session.keepForeign()
  try {
    await session.load()
    await session.save({items: model.items, collections: model.collections, spaces: model.spaces, foreign: {has: () => false}})
    await session.idle()
  } finally {
    await session.close()
  }
  fs.rmSync(path.join(s.media, 'people', personId, '.keepfin'), {recursive: true, force: true})
  registry.libraries[personId] = old
  fs.writeFileSync(s.registry, JSON.stringify(registry))
  return {libraryId: registryOf(s).libraries[personId].libraryId}
}

async function firstBuildSite() {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  await upload(s, bob, 'bob2.wav', 3)
  await favorite(s, bob, mine, true)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine]}}, bob)
  await importBoss(s)
  await stop(s)
  const old = await asFirstBuild(s, 'bob')
  const file = path.join(s.media, 'people', 'bob', 'Music', 'bob.wav')
  return {s, old, file, before: {hash: sha(file), mtime: fs.statSync(file).mtimeMs}}
}

const checkConverted = async (s: Site, old: {libraryId: string}, file: string, before: {hash: string; mtime: number}) => {
  assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true, 'his favourite')
  assert.equal((await itemOf(s, bob, 'bob2'))!.favorite, undefined)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  assert.deepEqual(await titles(s, boss), ['boss'])
  await stop(s)
  const record = registryOf(s).libraries.bob
  assert.equal(record.root, 'people/bob')
  assert.equal(record.format, 2)
  assert.notEqual(record.libraryId, old.libraryId)
  assert.ok(registryOf(s).retired!.some((one) => one.libraryId === old.libraryId && one.reason === 'rerooted'), 'the old one is kept as retired')
  assert.ok(fs.existsSync(path.join(s.media, '.keepfin', 'libraries', old.libraryId)), 'its records are not deleted')
  const mine = await stored(s, 'bob', true)
  assert.deepEqual(mine.items.map((item) => item.title).sort(), ['bob', 'bob2'])
  assert.ok(mine.items.every((item) => item.path.startsWith(path.join(s.media, 'people', 'bob', 'Music'))))
  const ops = textOf(path.join(s.media, 'people', 'bob', '.keepfin', 'ops'))
  assert.ok(ops.includes('Music/bob.wav') && !ops.includes('people/bob'), 'placements are relative to his folder now')
  assert.equal(sha(file), before.hash, 'the file is untouched')
  assert.equal(fs.statSync(file).mtimeMs, before.mtime)
}

test('a member library from the first build moves into their own folder once: items, favourites, playlists kept, files untouched', async () => {
  const {s, old, file, before} = await firstBuildSite()
  assert.equal(registryOf(s).libraries.bob.root, undefined)
  await boot(s, true)
  assert.ok(s.logs.some((line) => /^info library: the library of "bob" now has a folder of its own: 2 items, \d+ playlists, \d+ spaces \(0 left out\)/.test(line)), s.logs.join('\n'))
  await checkConverted(s, old, file, before)
  assert.ok(fs.readFileSync(path.join(s.config, 'server', 'members-conversion.jsonl'), 'utf8').includes('"step":"done"'))

  // started again: nothing is converted a second time
  s.logs.length = 0
  await boot(s, true)
  assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
  assert.ok(!s.logs.some((line) => /moving the library|folder of its own/.test(line)), s.logs.join('\n'))
  await stop(s)
})

for (const point of ['started', 'batch', 'described']) {
  test(`the move of a member library resumes after a crash at "${point}" and is never applied twice`, async () => {
    const {s, old, file, before} = await firstBuildSite()
    let crashed = false
    await boot(s, true, (name) => {
      if (name === `member:${point}` && !crashed) {
        crashed = true
        throw new Error('injected crash')
      }
    })
    assert.ok(crashed, `the point "${point}" was reached`)
    assert.ok(s.logs.some((line) => line.startsWith('error library:') && line.includes('injected crash')), s.logs.join('\n'))
    // the server went on with the library it had
    assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
    await stop(s)
    assert.equal(registryOf(s).libraries.bob.root, undefined, 'still the first build\'s record')

    s.logs.length = 0
    await boot(s, true)
    assert.ok(s.logs.some((line) => line.includes('picking up the move of the library of "bob"')), s.logs.join('\n'))
    await checkConverted(s, old, file, before)
    s.logs.length = 0
    await boot(s, true)
    assert.ok(!s.logs.some((line) => /moving the library|picking up the move/.test(line)))
    assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
    await stop(s)
  })
}

test('the first owner never lists files under the people folder, even with a space that covers the whole media folder', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  await upload(s, bob, 'bob.wav', 2)
  fs.writeFileSync(path.join(s.media, 'people', 'bob', 'loose.wav'), fs.readFileSync(path.join(s.media, 'people', 'bob', 'Music', 'bob.wav')))
  fs.writeFileSync(path.join(s.media, 'top.wav'), fs.readFileSync(path.join(s.media, 'people', 'bob', 'Music', 'bob.wav')))
  await s.host!.handle({op: 'spaceSave', spaceDef: {id: 'everything', name: 'Everything', kind: 'mixed', layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', folder: s.media, scanFolder: true}}, boss)
  await s.host!.handle({op: 'libraryScan'}, boss)
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline && !(await library(s, boss)).items.some((item) => item.title === 'top')) await new Promise((resolve) => setTimeout(resolve, 100))
  const mine = (await library(s, boss)).items
  assert.ok(mine.some((item) => item.title === 'top'), 'the file at the top is listed')
  assert.ok(!mine.some((item) => ['bob', 'loose'].includes(item.title)), 'nothing from the people folder')
  await stop(s)
})
