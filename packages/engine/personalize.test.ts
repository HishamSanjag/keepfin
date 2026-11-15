// What a person is told about the library: a space's items reach only its owner and the people it is shared with, whatever their role.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {PersonState} from '../../apps/server/people/state.js'
import type {LibraryBatchPush, LibraryDeltaPush, PushEvent, Snapshot} from '../shared/contracts.js'
import {defaultLibrarySettings, type LibrarySnapshot, type Space} from '../shared/library.js'
import type {JobCaller} from '../shared/jobsFor.js'
import {LibraryIndex} from './library/index.js'
import {SpaceAccessStore} from './library/spaceAccess.js'
import {createPersonalizer} from './personalize.js'

const olga: JobCaller = {personId: 'olga', role: 'owner'}
const otto: JobCaller = {personId: 'otto', role: 'owner'}
const bob: JobCaller = {personId: 'bob', role: 'person'}
const carol: JobCaller = {personId: 'carol', role: 'person'}

let dir: string
let index: LibraryIndex
let access: SpaceAccessStore
let settings: ReturnType<typeof defaultLibrarySettings>
let personalizer: ReturnType<typeof createPersonalizer>
const ids: Record<string, string> = {}
const states = new Map<string, PersonState>()

const own = (id: string, name: string): Space => ({id, name, kind: 'music', folder: path.join(dir, name), layout: 'flat', naming: 'title', skipExisting: false, type: 'folder', pinned: true})

async function add(name: string, space: string) {
  const file = path.join(settings.spaces.find((one) => one.id === space)!.folder, name)
  await fs.writeFile(file, name)
  const entry = await index.addFile(file, {space, managed: true})
  assert.ok(entry)
  ids[name] = entry.id
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-pers-'))
  settings = defaultLibrarySettings({downloads: path.join(dir, 'Downloads'), music: path.join(dir, 'Music'), videos: path.join(dir, 'Videos')})
  settings.spaces.push(own('bob-music', 'BobMusic'), own('carol-music', 'CarolMusic'), own('otto-music', 'OttoMusic'))
  for (const space of settings.spaces.filter((one) => one.type === 'folder')) await fs.mkdir(space.folder, {recursive: true})
  index = new LibraryIndex({file: path.join(dir, 'data', 'library.json'), artDir: path.join(dir, 'art'), ffmpeg: () => undefined, saveDelay: 10, pushDelay: 5, watch: false, analyse: false})
  await index.init()
  index.configure(settings)
  await add('olga-song.mp3', 'music')
  await add('olga-film.mp4', 'videos')
  await add('bob-song.mp3', 'bob-music')
  await add('carol-song.mp3', 'carol-music')
  await add('otto-song.mp3', 'otto-music')
  access = new SpaceAccessStore(path.join(dir, 'space-access.json'), () => 'olga')
  access.adopt('bob-music', 'bob')
  access.adopt('carol-music', 'carol')
  access.adopt('otto-music', 'otto')
  // Olga's videos are shared with Carol to look at
  access.setAccess('videos', {people: {carol: 'view'}})
  const people = {
    forPerson: (id: string) => {
      if (!states.has(id)) states.set(id, new PersonState(path.join(dir, 'people', id), 60_000))
      return {state: states.get(id)!, prefs: {merge: (value: never) => value, apply() {}, get: () => ({settings: {}})}}
    },
    folder: (id: string) => path.join(dir, 'people', id),
    followers: () => [],
  }
  personalizer = createPersonalizer({index, access, people, primaryPersonId: () => 'olga', jobOwner: () => undefined, nameOf: (id) => ({olga: 'Olga', bob: 'Bob', carol: 'Carol', otto: 'Otto'})[id]})
})
after(async () => {
  await index.close()
  await fs.rm(dir, {recursive: true, force: true})
})

const titles = (items: {title: string}[]) => items.map((item) => item.title).sort()
const library = (caller: JobCaller) => personalizer.personalize({...index.snapshot(), seq: 1}, caller) as LibrarySnapshot

test('everyone sees their own library and what is shared with them, an owner of the server included', () => {
  assert.deepEqual(titles(library(olga).items), ['olga-film', 'olga-song'])
  assert.deepEqual(titles(library(bob).items), ['bob-song'])
  assert.deepEqual(titles(library(carol).items), ['carol-song', 'olga-film'])
  assert.deepEqual(titles(library(otto).items), ['otto-song'])
})

test('an owner who is not the first one sees a member\'s private space no more than a member does', () => {
  for (const caller of [otto, olga]) assert.ok(!library(caller).items.some((item) => item.title === 'bob-song'))
})

test('a person does not get who added an item', () => {
  assert.ok(library(bob).items.every((item) => !('addedBy' in item)))
})

test('sharing a space with everyone lets a person in, and unsharing closes it', () => {
  access.setAccess('music', {everyone: 'view'})
  try {
    assert.deepEqual(titles(library(bob).items), ['bob-song', 'olga-song'])
  } finally {
    access.setAccess('music', undefined)
  }
  assert.deepEqual(titles(library(bob).items), ['bob-song'])
})

const spacesOf = (caller: JobCaller) => ((personalizer.personalize({jobs: [], settings: {library: settings, outDir: '/d', proxy: ''}} as unknown as Snapshot, caller) as Snapshot).settings.library.spaces)

test('a person is listed the spaces they own or share in, and the kept smart one', () => {
  const folders = (caller: JobCaller) => spacesOf(caller).filter((space) => space.type === 'folder').map((space) => space.id).sort()
  assert.deepEqual(folders(bob), ['bob-music'])
  assert.deepEqual(folders(carol), ['carol-music', 'videos'])
  assert.deepEqual(folders(olga), ['downloads', 'music', 'videos'])
  assert.deepEqual(folders(otto), ['otto-music'])
  assert.ok(spacesOf(bob).some((space) => space.id === 'favorites'))
})

test('the owner of a space reads who else gets in; the others read whose it is and their level', () => {
  assert.deepEqual(spacesOf(olga).find((space) => space.id === 'videos')?.access, {people: {carol: 'view'}})
  assert.equal(spacesOf(olga).find((space) => space.id === 'music')?.access, undefined)
  const shared = spacesOf(carol).find((space) => space.id === 'videos')
  assert.equal(shared?.from, 'Olga')
  assert.equal(shared?.level, 'view')
  assert.equal(shared?.access, undefined)
  const mine = spacesOf(carol).find((space) => space.id === 'carol-music')
  assert.equal(mine?.from, undefined)
  assert.equal(mine?.level, undefined)
})

test('each person\'s default spaces are theirs: the routes they see point at their own', () => {
  access.markWelcomed('bob', {music: 'bob-music', other: 'bob-music'})
  const shown = (personalizer.personalize({jobs: [], settings: {library: settings, outDir: '/d', proxy: ''}} as unknown as Snapshot, bob) as Snapshot).settings.library.routes
  assert.deepEqual(shown, {music: 'bob-music', other: 'bob-music'})
  const first = (personalizer.personalize({jobs: [], settings: {library: settings, outDir: '/d', proxy: ''}} as unknown as Snapshot, olga) as Snapshot).settings.library.routes
  assert.deepEqual(first, settings.routes)
})

test('a delta never carries a hidden item; one that moved out of sight is dropped', () => {
  const delta: LibraryDeltaPush = {type: 'libraryDelta', seq: 2, base: 1, items: index.snapshot().items, removedItems: ['x']}
  const seen = personalizer.personalize(delta, bob) as LibraryDeltaPush
  assert.deepEqual(titles(seen.items ?? []), ['bob-song'])
  assert.ok(seen.removedItems?.includes('x'))
  assert.ok(!seen.removedItems?.includes(ids['bob-song.mp3']))
  assert.ok(seen.removedItems?.includes(ids['olga-song.mp3']))
  // the first person is filtered the same way once others own spaces
  const first = personalizer.personalize(delta, olga) as LibraryDeltaPush
  assert.deepEqual(titles(first.items ?? []), ['olga-film', 'olga-song'])
})

test('a batch is filtered the same way', () => {
  const batch: LibraryBatchPush = {type: 'libraryBatch', seq: 2, index: 0, total: 1, items: index.snapshot().items}
  assert.deepEqual(titles((personalizer.personalize(batch, bob) as LibraryBatchPush).items), ['bob-song'])
  assert.deepEqual(titles((personalizer.personalize(batch, olga) as LibraryBatchPush).items), ['olga-film', 'olga-song'])
})

test('a library event is filtered for everyone', () => {
  const event: PushEvent = {type: 'library', library: {...index.snapshot(), seq: 3}}
  assert.deepEqual(titles((personalizer.personalize(event, bob) as {library: LibrarySnapshot}).library.items), ['bob-song'])
  assert.deepEqual(titles((personalizer.personalize(event, otto) as {library: LibrarySnapshot}).library.items), ['otto-song'])
})

test('problems about a space the person cannot see are not sent', () => {
  const snapshot = {...index.snapshot(), seq: 1, problems: [{space: 'bob-music', message: 'The folder for BobMusic is not available.'}, {space: 'downloads', message: 'The folder for Downloads is not available.'}]}
  assert.deepEqual((personalizer.personalize(snapshot, bob) as LibrarySnapshot).problems.map((problem) => problem.space), ['bob-music'])
  assert.deepEqual((personalizer.personalize(snapshot, olga) as LibrarySnapshot).problems.map((problem) => problem.space), ['downloads'])
})

test('downloaded collections drop hidden items and vanish when nothing visible is left', () => {
  const made = index.saveCollection({name: 'Shared', itemIds: [ids['olga-song.mp3'], ids['bob-song.mp3']]})
  const only = index.saveCollection({name: 'Private', itemIds: [ids['olga-song.mp3']]})
  const asDownloaded = (id: string) => ({...index.collection(id), kind: 'album' as const})
  const snapshot = {...index.snapshot(), seq: 1, collections: [asDownloaded(made.id), asDownloaded(only.id)]}
  const seen = personalizer.personalize(snapshot, bob) as LibrarySnapshot
  assert.deepEqual(seen.collections.map((one) => [one.name, one.itemIds]), [['Shared', [ids['bob-song.mp3']]]])
  assert.deepEqual((personalizer.personalize(snapshot, olga) as LibrarySnapshot).collections.map((one) => [one.name, one.itemIds]), [['Shared', [ids['olga-song.mp3']]], ['Private', [ids['olga-song.mp3']]]])
})

test('the first person\'s own playlists stay, with only the items they can see', () => {
  const list = index.saveCollection({name: 'Olga list', itemIds: [ids['olga-song.mp3'], ids['bob-song.mp3']]})
  const seen = personalizer.personalize({...index.snapshot(), seq: 1}, olga) as LibrarySnapshot
  assert.deepEqual(seen.collections.find((one) => one.id === list.id)?.itemIds, [ids['olga-song.mp3']])
  const empty = index.saveCollection({name: 'Empty list'})
  assert.ok((personalizer.personalize({...index.snapshot(), seq: 1}, olga) as LibrarySnapshot).collections.some((one) => one.id === empty.id))
})

test('a person\'s own playlist never lists an item that is hidden from them', () => {
  const state = personalizer.view(bob)
  const list = state.saveCollection({name: 'Mine', itemIds: [ids['bob-song.mp3']]})
  states.get('bob')!.savePlaylist({...list, itemIds: [ids['bob-song.mp3'], ids['olga-song.mp3']]})
  const seen = personalizer.personalize({...index.snapshot(), seq: 1}, bob) as LibrarySnapshot
  assert.deepEqual(seen.collections.find((one) => one.id === list.id)?.itemIds, [ids['bob-song.mp3']])
})

test('a person cannot favorite or play an item hidden from them, as for an unknown one', () => {
  const view = personalizer.view(bob)
  assert.throws(() => view.setFavorite([ids['olga-song.mp3']], true), /no longer in your library/)
  assert.throws(() => view.setFavorite(['nope'], true), /no longer in your library/)
  assert.throws(() => view.recordPlayback(ids['olga-song.mp3'], 1, false), /no longer in your library/)
  assert.doesNotThrow(() => view.setFavorite([ids['bob-song.mp3']], true))
  assert.equal(view.itemOverlay(ids['olga-song.mp3']), undefined)
})

test('a person\'s own playlist is made in a space they can see', () => {
  const list = personalizer.view(bob).saveCollection({name: 'Where', space: 'music'})
  assert.equal(list.space, 'bob-music')
})

test('a person\'s own change is a delta without hidden items', () => {
  const delta = personalizer.personalDelta(bob, {itemIds: [ids['bob-song.mp3'], ids['olga-song.mp3']]}, 7)
  assert.deepEqual(titles(delta.items ?? []), ['bob-song'])
})

test('with nobody else owning a space the first person gets every value back unchanged', async () => {
  const solo = new SpaceAccessStore(path.join(dir, 'solo.json'), () => 'olga')
  const alone = createPersonalizer({index, access: solo, primaryPersonId: () => 'olga', jobOwner: () => undefined})
  const event: PushEvent = {type: 'library', library: {...index.snapshot(), seq: 3}}
  assert.equal(alone.personalize(event, olga), event)
  assert.equal(alone.visibility(olga).restricted, false)
  assert.equal(alone.personalize({jobs: [], settings: {library: settings}} as unknown as Snapshot, olga) !== undefined, true)
})
