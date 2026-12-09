import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Collection, Space} from '../../shared/library.js'
import type {LibraryEntry, LibraryPersistence, PersistedDelta, PersistedLibrary} from './index.js'
import {PartitionedPersistence} from './partition.js'

const entry = (id: string, space: string, extra: Partial<LibraryEntry> = {}): LibraryEntry =>
  ({id, space, path: `${id}.mp3`, folder: '', kind: 'audio', title: id, size: 1, modifiedAt: 1, addedAt: 1, hasArt: false, managed: true, ...extra}) as LibraryEntry
const collection = (id: string, space: string, extra: Partial<Collection> = {}): Collection =>
  ({id, name: id, kind: 'playlist', space, itemIds: [], seen: [], createdAt: 1, updatedAt: 1, ...extra}) as Collection
const space = (id: string) => ({id, name: id}) as Space

type Log = {who: string; model: PersistedLibrary; ids?: string[]; entries?: Map<string, LibraryEntry | undefined>}

/** An in-memory library that records what it is asked to save. */
function fake(who: string, initial: PersistedLibrary, calls: Log[]) {
  const listeners = new Set<() => void>()
  const art: string[] = []
  const persistence: LibraryPersistence & {remote?: PersistedDelta | PersistedLibrary; listeners: Set<() => void>; art: string[]} = {
    listeners,
    art,
    load: async () => initial,
    fetchRemote: async () => persistence.remote ?? {items: [], removedItems: [], collections: [], removedCollections: []},
    applyRemote: (fetched) => fetched as PersistedDelta | PersistedLibrary,
    save: async (model) => {
      const log: Log = {who, model: {items: model.items, collections: model.collections, spaces: model.spaces, routes: model.routes, foreign: model.foreign}}
      if (model.touched) {
        log.ids = [...model.touched.ids]
        log.entries = new Map(model.touched.ids.map((id) => [id, model.touched!.entry(id)]))
      }
      calls.push(log)
    },
    onRemoteChange: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    noteArt: (id) => void art.push(id),
    folderArt: async (id) => `${who}/${id}.jpg`,
    artDirOf: () => `${who}/art`,
  }
  return persistence
}

// Spaces a* belong to ann (the first owner), b* to bob.
const ownerOf = (id: string | undefined) => (id?.startsWith('b') ? 'bob' : 'ann')

function setup(collectionOwner?: (c: Collection) => string | undefined) {
  const calls: Log[] = []
  const ann = fake('ann', {items: [entry('i1', 'a1', {favorite: true, plays: 3}), entry('i2', 'a1')], collections: [collection('c1', 'a1'), collection('own1', 'a1', {kind: 'own'})], spaces: [space('a1')], routes: {music: 'a1', other: 'a1'}}, calls)
  const bob = fake('bob', {items: [entry('j1', 'b1')], collections: [collection('c2', 'b1')], spaces: [space('b1')], routes: {music: 'b1', other: 'b1'}}, calls)
  const partition = new PartitionedPersistence({parts: [{personId: 'ann', persistence: ann}, {personId: 'bob', persistence: bob}], ownerOf, primary: 'ann', collectionOwner})
  return {calls, ann, bob, partition}
}

test('load: the union of every library, routes from the primary, personal fields kept', async () => {
  const {partition} = setup()
  const model = await partition.load()
  assert.deepEqual(model.items.map((e) => e.id), ['i1', 'i2', 'j1'])
  assert.equal(model.items[0].favorite, true)
  assert.equal(model.items[0].plays, 3)
  assert.deepEqual(model.collections.map((c) => c.id), ['c1', 'own1', 'c2'])
  assert.deepEqual(model.spaces!.map((s) => s.id), ['a1', 'b1'])
  assert.deepEqual(model.routes, {music: 'a1', other: 'a1'})
})

test('each library is told what the other libraries hold, so its playlists can keep entries for those items', async () => {
  const {partition, calls, ann, bob} = setup()
  let told = 0
  ann.keepForeign = () => void told++
  bob.keepForeign = () => void told++
  const again = new PartitionedPersistence({parts: [{personId: 'ann', persistence: ann}, {personId: 'bob', persistence: bob}], ownerOf, primary: 'ann'})
  assert.equal(told, 2, 'both are told they are part of a union')
  const model = await partition.load()
  await partition.save({items: model.items, collections: model.collections, spaces: model.spaces, routes: model.routes})
  const annSaw = calls.find((c) => c.who === 'ann')!.model.foreign!
  const bobSaw = calls.find((c) => c.who === 'bob')!.model.foreign!
  assert.deepEqual(['i1', 'j1', 'nope'].map((id) => annSaw.has(id)), [false, true, false], 'ann: bob\'s item is foreign, her own and unknown ones are not')
  assert.deepEqual(['i1', 'j1', 'nope'].map((id) => bobSaw.has(id)), [true, false, false])
  assert.ok(again)
})

test('ownership lookups follow load', async () => {
  const {partition} = setup()
  await partition.load()
  assert.equal(partition.ownerOfItem('i1'), 'ann')
  assert.equal(partition.ownerOfItem('j1'), 'bob')
  assert.equal(partition.ownerOfItem('nope'), undefined)
  assert.equal(partition.ownerOfCollection('c2'), 'bob')
  assert.equal(partition.ownerOfCollection('nope'), undefined)
  assert.equal(partition.ownerOfSpace('b1'), 'bob')
  assert.equal(partition.ownerOfSpace('a1'), 'ann')
})

test('a space held by two libraries (a kept space) shows once', async () => {
  const calls: Log[] = []
  const ann = fake('ann', {items: [], collections: [], spaces: [space('favorites'), space('a1')]}, calls)
  const bob = fake('bob', {items: [], collections: [], spaces: [space('favorites'), space('b1')]}, calls)
  const p = new PartitionedPersistence({parts: [{personId: 'ann', persistence: ann}, {personId: 'bob', persistence: bob}], ownerOf, primary: 'ann'})
  assert.deepEqual((await p.load()).spaces!.map((s) => s.id), ['favorites', 'a1', 'b1'])
})

test('save splits the whole model by the owner of each space; routes go to the primary only', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  await partition.save({items: model.items, collections: model.collections, spaces: model.spaces, routes: model.routes})
  assert.equal(calls.length, 2)
  const ann = calls.find((c) => c.who === 'ann')!.model
  const bob = calls.find((c) => c.who === 'bob')!.model
  assert.deepEqual(ann.items.map((e) => e.id), ['i1', 'i2'])
  assert.deepEqual(bob.items.map((e) => e.id), ['j1'])
  assert.deepEqual(ann.collections.map((c) => c.id), ['c1', 'own1'])
  assert.deepEqual(bob.collections.map((c) => c.id), ['c2'])
  assert.deepEqual(ann.spaces!.map((s) => s.id), ['a1'])
  assert.deepEqual(bob.spaces!.map((s) => s.id), ['b1'])
  assert.deepEqual(ann.routes, {music: 'a1', other: 'a1'})
  assert.equal(bob.routes, undefined)
  assert.equal(ann.items[0].favorite, true)
})

test('touched ids split by owner; a removed id goes to the library that held it', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  const changed = entry('j1', 'b1', {title: 'new'})
  const added = entry('j2', 'b1')
  const live = new Map<string, LibraryEntry>([['j1', changed], ['j2', added], ['i1', model.items[0]]])
  await partition.save({
    items: [],
    collections: model.collections,
    spaces: model.spaces,
    touched: {ids: ['j1', 'j2', 'i1', 'i2'], entry: (id) => live.get(id), all: () => [...live.values()]},
  })
  const ann = calls.find((c) => c.who === 'ann')!
  const bob = calls.find((c) => c.who === 'bob')!
  assert.deepEqual(ann.ids!.sort(), ['i1', 'i2'])
  assert.equal(ann.entries!.get('i2'), undefined) // removed
  assert.deepEqual(bob.ids!.sort(), ['j1', 'j2'])
  assert.equal(bob.entries!.get('j1')!.title, 'new')
  assert.equal(partition.ownerOfItem('j2'), 'bob')
  assert.equal(partition.ownerOfItem('i2'), undefined)
})

test('an item that changes owner is written to the new library before the old one removes it', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  const moved = {...model.items[1], space: 'b1'} // i2 moves from ann's space to bob's
  await partition.save({items: [model.items[0], moved, model.items[2]], collections: model.collections, spaces: model.spaces})
  const order = calls.map((c) => `${c.who}:${c.model.items.map((e) => e.id).join(',')}`)
  assert.deepEqual(order, ['bob:i2,j1', 'ann:i1'])
  assert.equal(partition.ownerOfItem('i2'), 'bob')
})

test('touched: a moved id is added to the new owner first, then removed from the old one', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  const moved = {...model.items[1], space: 'b1'}
  await partition.save({items: [], collections: model.collections, spaces: model.spaces, touched: {ids: ['i2'], entry: () => moved, all: () => [moved]}})
  const steps = calls.map((c) => `${c.who}:${c.ids!.join(',')}:${c.entries!.get('i2') ? 'has' : 'none'}`)
  assert.deepEqual(steps, ['bob:i2:has', 'ann:i2:none'])
})

test('a collection moves between libraries with the same ordering', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  const moved = {...model.collections[0], space: 'b1'}
  await partition.save({items: model.items, collections: [moved, ...model.collections.slice(1)], spaces: model.spaces})
  const order = calls.map((c) => `${c.who}:${c.model.collections.map((x) => x.id).join(',')}`)
  assert.deepEqual(order, ['bob:c1,c2', 'ann:own1'])
})

test('a swap keeps each side until the other has its copy', async () => {
  const {partition, calls} = setup()
  const model = await partition.load()
  const toBob = {...model.items[1], space: 'b1'} // i2 ann -> bob
  const toAnn = {...model.items[2], space: 'a1'} // j1 bob -> ann
  await partition.save({items: [model.items[0], toBob, toAnn], collections: model.collections, spaces: model.spaces})
  const order = calls.map((c) => `${c.who}:${c.model.items.map((e) => e.id).sort().join(',')}`)
  assert.deepEqual(order, ['ann:i1,j1,i2', 'bob:i2,j1', 'ann:i1,j1', 'bob:i2'].map((s) => s.split(':').map((x, i) => (i ? x.split(',').sort().join(',') : x)).join(':')))
})

test('collectionOwner is asked first; a collection with no space stays where it is, else the primary', async () => {
  const {partition, calls} = setup((c) => (c.id === 'mine' ? 'bob' : undefined))
  const model = await partition.load()
  const own = collection('mine', '', {kind: 'own'})
  const orphan = collection('orphan', '')
  const kept = {...model.collections[2], space: ''} // c2 is held by bob, has no space now
  await partition.save({items: model.items, collections: [...model.collections.slice(0, 2), kept, own, orphan], spaces: model.spaces})
  assert.deepEqual(calls.find((c) => c.who === 'bob')!.model.collections.map((c) => c.id), ['c2', 'mine'])
  assert.deepEqual(calls.find((c) => c.who === 'ann')!.model.collections.map((c) => c.id), ['c1', 'own1', 'orphan'])
  assert.equal(partition.ownerOfCollection('mine'), 'bob')
  assert.equal(partition.ownerOfCollection('orphan'), 'ann')
})

test('remote changes from several libraries merge into one delta', async () => {
  const {partition, ann, bob} = setup()
  await partition.load()
  ann.remote = {items: [entry('i3', 'a1')], removedItems: ['i2'], collections: [], removedCollections: []}
  bob.remote = {items: [], removedItems: ['j1'], collections: [collection('c3', 'b1')], removedCollections: ['c2']}
  const delta = partition.applyRemote(await partition.fetchRemote()) as PersistedDelta
  assert.deepEqual(delta.items.map((e) => e.id), ['i3'])
  assert.deepEqual(delta.removedItems.sort(), ['i2', 'j1'])
  assert.deepEqual(delta.collections.map((c) => c.id), ['c3'])
  assert.deepEqual(delta.removedCollections, ['c2'])
  assert.equal(partition.ownerOfItem('i3'), 'ann')
  assert.equal(partition.ownerOfItem('j1'), undefined)
})

test('a move seen remotely is an add in one library and a remove in the other: the add wins', async () => {
  const {partition, ann, bob} = setup()
  await partition.load()
  ann.remote = {items: [], removedItems: ['i2'], collections: [], removedCollections: []}
  bob.remote = {items: [entry('i2', 'b1')], removedItems: [], collections: [], removedCollections: []}
  const delta = partition.applyRemote(await partition.fetchRemote()) as PersistedDelta
  assert.deepEqual(delta.items.map((e) => e.id), ['i2'])
  assert.deepEqual(delta.removedItems, [])
  assert.equal(partition.ownerOfItem('i2'), 'bob')
})

test('a whole library from one part rebuilds the union from every part latest model', async () => {
  const {partition, ann, bob, calls} = setup()
  await partition.load()
  bob.remote = {items: [entry('j9', 'b1')], collections: [], spaces: [space('b1')], routes: {music: 'b1', other: 'b1'}}
  ann.remote = {items: [entry('i3', 'a1')], removedItems: ['i1'], collections: [], removedCollections: []}
  const whole = partition.applyRemote(await partition.fetchRemote()) as PersistedLibrary
  assert.deepEqual(whole.items.map((e) => e.id), ['i2', 'i3', 'j9'])
  assert.deepEqual(whole.routes, {music: 'a1', other: 'a1'})
  assert.equal(calls.length, 0)
})

test('onRemoteChange subscribes to every part and unsubscribes them all', async () => {
  const {partition, ann, bob} = setup()
  const off = partition.onRemoteChange(() => undefined)
  assert.equal(ann.listeners.size + bob.listeners.size, 2)
  off()
  assert.equal(ann.listeners.size + bob.listeners.size, 0)
})

test('art goes to the library that holds the item, else the primary', async () => {
  const {partition, ann, bob} = setup()
  await partition.load()
  partition.noteArt('j1', true)
  partition.noteArt('unknown', true)
  assert.deepEqual(bob.art, ['j1'])
  assert.deepEqual(ann.art, ['unknown'])
  assert.equal(await partition.folderArt('j1'), 'bob/j1.jpg')
  assert.equal(await partition.folderArt('unknown'), 'ann/unknown.jpg')
})

test('the art folder is the holder library\'s, or the owner of the item\'s space for a new item', async () => {
  const {partition} = setup()
  await partition.load()
  assert.equal(partition.artDirOf('j1'), 'bob/art')
  assert.equal(partition.artDirOf('i1'), 'ann/art')
  assert.equal(partition.artDirOf('new', 'b1'), 'bob/art')
  assert.equal(partition.artDirOf('new', 'a1'), 'ann/art')
  assert.equal(partition.artDirOf('new'), 'ann/art')
})

test('addPart: a library that appears later is loaded, saved to and listened to', async () => {
  const {partition, calls, ann} = setup()
  await partition.load()
  const off = partition.onRemoteChange(() => undefined)
  const cal = fake('cal', {items: [], collections: [], spaces: []}, calls)
  await partition.addPart({personId: 'cal', persistence: cal})
  assert.equal(cal.listeners.size, 1)
  assert.equal(ann.listeners.size, 1)
  await assert.rejects(() => partition.addPart({personId: 'cal', persistence: cal}), /already part/)
  off()
  assert.equal(cal.listeners.size, 0)
})

test('addPart: a space of the new person is written to their library', async () => {
  const calls: Log[] = []
  const ann = fake('ann', {items: [entry('i1', 'c1')], collections: [], spaces: [space('c1')], routes: {music: 'c1', other: 'c1'}}, calls)
  const cal = fake('cal', {items: [], collections: [], spaces: []}, calls)
  const owner = (id: string | undefined) => (id?.startsWith('c') ? 'cal' : 'ann')
  const partition = new PartitionedPersistence({parts: [{personId: 'ann', persistence: ann}], ownerOf: owner, primary: 'ann'})
  const model = await partition.load()
  assert.deepEqual(partition.misplaced(), {items: 0, collections: 0, spaces: 0})
  await partition.addPart({personId: 'cal', persistence: cal})
  assert.deepEqual(partition.misplaced(), {items: 1, collections: 0, spaces: 1})
  await partition.save({items: model.items, collections: model.collections, spaces: model.spaces, routes: model.routes})
  assert.deepEqual(partition.misplaced(), {items: 0, collections: 0, spaces: 0})
  assert.equal(partition.ownerOfItem('i1'), 'cal')
  const toCal = calls.filter((call) => call.who === 'cal').at(-1)!
  assert.deepEqual(toCal.model.items.map((e) => e.id), ['i1'])
  const toAnn = calls.filter((call) => call.who === 'ann').at(-1)!
  assert.deepEqual(toAnn.model.items, [])
  assert.deepEqual(toAnn.model.routes, {music: 'c1', other: 'c1'})
})
