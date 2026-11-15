import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {LibraryBatchPush, LibraryDeltaPush} from '../../shared/contracts.js'
import {defaultLibrarySettings, type Collection, type LibraryItem, type LibrarySnapshot} from '../../shared/library.js'
import {PersonState} from '../../../apps/server/people/state.js'
import {LibraryIndex} from './index.js'
import {handleLibraryRequest, type LibraryDeps} from './ops.js'
import {unrestricted, visibilityFor} from './visibility.js'
import {overlayView, personalizeCollections, personalizeItem, personalizeLibrary, primaryView} from './personView.js'

async function setup() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-person-'))
  const settings = defaultLibrarySettings({downloads: path.join(dir, 'Downloads'), music: path.join(dir, 'Music'), videos: path.join(dir, 'Videos')})
  for (const space of settings.spaces.filter((item) => item.type === 'folder')) await fs.mkdir(space.folder, {recursive: true})
  const index = new LibraryIndex({file: path.join(dir, 'data', 'library.json'), artDir: path.join(dir, 'art'), ffmpeg: () => undefined, saveDelay: 10, pushDelay: 5, watch: false, analyse: false})
  await index.init()
  index.configure(settings)
  const add = async (name: string) => {
    const file = path.join(settings.spaces[1].folder, name)
    await fs.mkdir(path.dirname(file), {recursive: true})
    await fs.writeFile(file, 'x')
    const entry = await index.addFile(file, {space: 'music', managed: true})
    assert.ok(entry)
    return entry.id
  }
  const state = new PersonState(path.join(dir, 'person'), 60_000)
  const deps = {index, manager: {}, undo: {record() {}}} as unknown as LibraryDeps
  return {dir, index, add, state, deps, cleanup: async () => {
    await index.close()
    await fs.rm(dir, {recursive: true, force: true})
  }}
}
await fs.mkdir(os.tmpdir(), {recursive: true})

const item = (id: string, extra: Partial<LibraryItem> = {}) => ({id, title: id, ...extra}) as LibraryItem
const list = (id: string, kind: Collection['kind'], itemIds: string[] = []) => ({id, name: id, kind, space: 'music', itemIds, seen: [], createdAt: 1, updatedAt: 1}) as Collection

test('the primary view gives the same results as the index called directly', async () => {
  const a = await setup()
  const b = await setup()
  try {
    const [a1, a2] = [await a.add('one.mp3'), await a.add('two.mp3')]
    const [b1, b2] = [await b.add('one.mp3'), await b.add('two.mp3')]
    // through the operations (primary view)
    await handleLibraryRequest({op: 'libraryFavorite', id: a1, favorite: true} as never, a.deps)
    await handleLibraryRequest({op: 'libraryPlayback', id: a1, position: 40, finished: false} as never, a.deps)
    const made = (await handleLibraryRequest({op: 'collectionSave', collection: {name: ' Mix ', itemIds: [a1]}} as never, a.deps)) as Collection
    await handleLibraryRequest({op: 'collectionAdd', id: made.id, ids: [a2]} as never, a.deps)
    await handleLibraryRequest({op: 'collectionReorder', id: made.id, ids: [a2]} as never, a.deps)
    // directly on the index
    b.index.setFavorite([b1], true)
    b.index.recordPlayback(b1, 40, false)
    const direct = b.index.saveCollection({name: ' Mix ', itemIds: [b1]})
    b.index.addToCollection(direct.id, [b2])
    b.index.reorderCollection(direct.id, [b2])
    const pick = (index: LibraryIndex, first: string) => {
      const snap = index.snapshot()
      const entry = snap.items.find((it) => it.id === first)!
      return {fav: entry.favorite, plays: entry.plays, position: entry.position, names: snap.collections.map((c) => [c.name, c.itemIds.map((id) => snap.items.find((it) => it.id === id)!.title)])}
    }
    assert.deepEqual(pick(a.index, a1), pick(b.index, b1))
    assert.deepEqual(pick(a.index, a1).names, [['Mix', ['two', 'one']]])
  } finally {
    await a.cleanup()
    await b.cleanup()
  }
})

test('the index records playback by the shared rules', async () => {
  const f = await setup()
  try {
    const id = await f.add('song.mp3')
    f.index.recordPlayback(id, 10, false)
    assert.equal(f.index.lookup(id)?.plays, undefined)
    f.index.recordPlayback(id, 35, false)
    f.index.recordPlayback(id, 40, false)
    assert.equal(f.index.lookup(id)?.plays, 1)
    f.index.recordPlayback(id, 100, true)
    assert.equal(f.index.lookup(id)?.position, undefined)
  } finally {
    await f.cleanup()
  }
})

test('an overlay view writes the person only, never the index', async () => {
  const f = await setup()
  try {
    const id = await f.add('song.mp3')
    const before = JSON.stringify(f.index.snapshot())
    let writes = 0
    const guarded = /^(setFavorite|recordPlayback|saveCollection|deleteCollection|addToCollection|removeFromCollection|reorderCollection|restoreCollection|markOpened)$/
    const spy = new Proxy(f.index, {get(target, key) {
      const value = Reflect.get(target, key)
      if (guarded.test(String(key))) return () => void writes++
      return typeof value === 'function' ? value.bind(target) : value
    }}) as LibraryIndex
    const view = overlayView(spy, f.state, () => 1000)
    await handleLibraryRequest({op: 'libraryFavorite', id, favorite: true} as never, f.deps, view)
    await handleLibraryRequest({op: 'libraryPlayback', id, position: 50, finished: false} as never, f.deps, view)
    const made = (await handleLibraryRequest({op: 'collectionSave', collection: {name: 'Mine', itemIds: [id, 'ghost']}} as never, f.deps, view)) as Collection
    assert.deepEqual(made.itemIds, [id])
    await handleLibraryRequest({op: 'collectionRemove', id: made.id, ids: [id]} as never, f.deps, view)
    await handleLibraryRequest({op: 'collectionAdd', id: made.id, ids: [id]} as never, f.deps, view)
    await handleLibraryRequest({op: 'collectionReorder', id: made.id, ids: [id]} as never, f.deps, view)
    const renamed = (await handleLibraryRequest({op: 'playlistSave', playlist: {id: made.id, name: 'Renamed'}} as never, f.deps, view)) as Collection
    assert.equal(renamed.name, 'Renamed')
    assert.equal(writes, 0)
    assert.equal(JSON.stringify(f.index.snapshot()), before)
    assert.deepEqual(f.state.overlay(id), {favorite: true, plays: 1, lastPlayedAt: 1000, position: 50, watched: undefined})
    assert.equal(view.ownPlaylists().length, 1)
    assert.deepEqual(view.favoriteIds(), [id])
    await handleLibraryRequest({op: 'collectionDelete', id: made.id} as never, f.deps, view)
    assert.deepEqual(view.ownPlaylists(), [])
    await assert.rejects(handleLibraryRequest({op: 'libraryFavorite', id: 'nope', favorite: true} as never, f.deps, view), /no longer in your library/)
    await assert.rejects(handleLibraryRequest({op: 'collectionSave', collection: {name: '  '}} as never, f.deps, view), /name/)
  } finally {
    await f.cleanup()
  }
})

test('an overlay view refuses songs from the owner device and the owner collections', async () => {
  const f = await setup()
  try {
    const view = overlayView(f.index, f.state)
    await assert.rejects(handleLibraryRequest({op: 'libraryFavorite', id: 'dm-abc', favorite: true} as never, f.deps, view), /stay with its owner/)
    await assert.rejects(handleLibraryRequest({op: 'libraryPlayback', id: 'dm-abc', position: 1} as never, f.deps, view), /stay with its owner/)
    await assert.rejects(handleLibraryRequest({op: 'collectionSave', collection: {name: 'X', itemIds: ['dm-abc']}} as never, f.deps, view), /stay with its owner/)
    const shared = f.index.saveCollection({name: 'Owner list'})
    await assert.rejects(handleLibraryRequest({op: 'collectionDelete', id: shared.id} as never, f.deps, view), /no longer exists/)
    assert.equal(f.index.collection(shared.id).name, 'Owner list')
  } finally {
    await f.cleanup()
  }
})

test('personalizing items and collections', () => {
  const mine = {favorite: true, plays: 2, lastPlayedAt: 9, position: 4, watched: true}
  assert.deepEqual(personalizeItem(item('a', {favorite: true, plays: 7, position: 1}), {...mine, favorite: false, plays: 0, position: undefined, watched: false, lastPlayedAt: undefined}), item('a'))
  assert.deepEqual(personalizeItem(item('a', {plays: 7}), mine), item('a', mine))
  assert.deepEqual(personalizeCollections([list('s', 'playlist'), list('o', 'own')], [list('p', 'own')]).map((c) => c.id), ['s', 'p'])
})

test('personalizing a snapshot, a delta and a batch', () => {
  const view = {
    personal: true,
    visibility: unrestricted,
    itemOverlay: (id: string) => ({favorite: id === 'a', plays: 0}),
    ownPlaylists: () => [list('p', 'own', ['a'])],
  } as unknown as Parameters<typeof personalizeLibrary>[1]
  const items = [item('a', {plays: 5}), item('dm-1'), item('b', {favorite: true})]
  const meta = {scanning: false, problems: [], deviceMusic: {enabled: true}} as never
  const snapshot = personalizeLibrary({items, collections: [list('o', 'own'), list('s', 'album')], scanning: false, problems: [], deviceMusic: {enabled: true}} as unknown as LibrarySnapshot, view)
  assert.deepEqual(snapshot.items, [item('a', {favorite: true}), item('b')])
  assert.deepEqual(snapshot.collections.map((c) => c.id), ['s', 'p'])
  assert.equal(snapshot.deviceMusic, undefined)
  const batched = personalizeLibrary({items: [], collections: [], batched: true, scanning: false, problems: []} as LibrarySnapshot, view)
  assert.deepEqual(batched.collections, [])
  const delta = personalizeLibrary({type: 'libraryDelta', seq: 2, base: 1, items, collections: [list('o', 'own'), list('s', 'album')], removedItems: ['x'], meta} as LibraryDeltaPush, view)
  assert.deepEqual(delta.items, [item('a', {favorite: true}), item('b')])
  assert.deepEqual(delta.collections?.map((c) => c.id), ['s'])
  assert.deepEqual(delta.removedItems, ['x'])
  assert.equal(delta.meta?.deviceMusic, undefined)
  const batch = personalizeLibrary({type: 'libraryBatch', seq: 2, index: 0, total: 1, items, collections: [list('o', 'own')], meta} as LibraryBatchPush, view)
  assert.deepEqual(batch.collections?.map((c) => c.id), ['p'])
  assert.deepEqual(batch.items.map((i) => i.id), ['a', 'b'])
  const owner = {personal: false, visibility: unrestricted} as unknown as Parameters<typeof personalizeLibrary>[1]
  assert.equal(personalizeLibrary(snapshot, owner), snapshot)
  assert.equal(typeof primaryView, 'function')
})

test('the first person, once others own spaces, is filtered by what they may see but keeps their device songs and own playlists', () => {
  const see = visibilityFor({personId: 'olga'}, {ownerOf: (space) => (space === 'bobs' ? 'bob' : 'olga'), accessOf: () => undefined, lookup: () => undefined})
  const view = {personal: false, visibility: see, ownPlaylists: () => []} as unknown as Parameters<typeof personalizeLibrary>[1]
  const mine = {...item('a'), space: 'music'}
  const theirs = {...item('b'), space: 'bobs'}
  const device = {...item('dm-1'), space: 'device'}
  const own = {id: 'o', name: 'o', kind: 'own', space: 'music', itemIds: ['a'], seen: [], createdAt: 1, updatedAt: 1} as Collection
  const album = {...own, id: 'al', kind: 'album', itemIds: ['b']} as Collection
  const seen = personalizeLibrary({items: [mine, theirs, device], collections: [own, album], scanning: false, problems: [{space: 'bobs', message: 'x'}], deviceMusic: {enabled: true}} as unknown as LibrarySnapshot, view)
  assert.deepEqual(seen.items.map((one) => one.id), ['a', 'dm-1'])
  assert.deepEqual(seen.collections.map((one) => one.id), ['o'])
  assert.deepEqual(seen.problems, [])
  assert.deepEqual(seen.deviceMusic, {enabled: true})
})
