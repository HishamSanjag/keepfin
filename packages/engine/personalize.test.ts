// What a person is told about the library: hidden items and spaces never reach them, an owner and the desktop see everything.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {PersonState} from '../../apps/server/people/state.js'
import type {LibraryBatchPush, LibraryDeltaPush, PushEvent, Snapshot} from '../shared/contracts.js'
import {defaultLibrarySettings, type LibrarySnapshot} from '../shared/library.js'
import type {JobCaller} from '../shared/jobsFor.js'
import {LibraryIndex} from './library/index.js'
import {SpaceAccessStore} from './library/spaceAccess.js'
import {createPersonalizer} from './personalize.js'

const owner: JobCaller = {personId: 'olga', role: 'owner'}
const otherOwner: JobCaller = {personId: 'otto', role: 'owner'}
const bob: JobCaller = {personId: 'bob', role: 'person'}
const carol: JobCaller = {personId: 'carol', role: 'person'}

let dir: string
let index: LibraryIndex
let access: SpaceAccessStore
let personalizer: ReturnType<typeof createPersonalizer>
const ids: Record<string, string> = {}
const states = new Map<string, PersonState>()

async function add(name: string, space: 'music' | 'videos', addedBy?: string) {
  const folder = space === 'music' ? path.join(dir, 'Music') : path.join(dir, 'Videos')
  const file = path.join(folder, name)
  await fs.writeFile(file, name)
  const entry = await index.addFile(file, {space, managed: true, addedBy})
  assert.ok(entry)
  ids[name] = entry.id
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-pers-'))
  const settings = defaultLibrarySettings({downloads: path.join(dir, 'Downloads'), music: path.join(dir, 'Music'), videos: path.join(dir, 'Videos')})
  for (const space of settings.spaces.filter((one) => one.type === 'folder')) await fs.mkdir(space.folder, {recursive: true})
  index = new LibraryIndex({file: path.join(dir, 'data', 'library.json'), artDir: path.join(dir, 'art'), ffmpeg: () => undefined, saveDelay: 10, pushDelay: 5, watch: false, analyse: false})
  await index.init()
  index.configure(settings)
  // music: owner-only; videos: shared with carol only
  await add('owner-song.mp3', 'music')
  await add('bob-song.mp3', 'music', 'bob')
  await add('carol-song.mp3', 'music', 'carol')
  await add('owner-film.mp4', 'videos')
  await add('bob-film.mp4', 'videos', 'bob')
  access = new SpaceAccessStore(path.join(dir, 'space-access.json'))
  access.set('videos', {people: ['carol']})
  const people = {
    forPerson: (id: string) => {
      if (!states.has(id)) states.set(id, new PersonState(path.join(dir, 'people', id), 60_000))
      return {state: states.get(id)!, prefs: {merge: (value: never) => value, apply() {}, get: () => ({settings: {}})}}
    },
    folder: (id: string) => path.join(dir, 'people', id),
    followers: () => [],
  }
  personalizer = createPersonalizer({index, access, people, primaryPersonId: () => 'olga', jobOwner: () => undefined})
})
after(async () => {
  await index.close()
  await fs.rm(dir, {recursive: true, force: true})
})

const titles = (items: {title: string}[]) => items.map((item) => item.title).sort()
const library = (caller: JobCaller) => personalizer.personalize({...index.snapshot(), seq: 1}, caller) as LibrarySnapshot

test('an owner and the primary person see every item', () => {
  const all = ['bob-film', 'bob-song', 'carol-song', 'owner-film', 'owner-song']
  assert.deepEqual(titles(library(owner).items), all)
  assert.deepEqual(titles(library(otherOwner).items), all)
})

test('a person sees what they added and the spaces shared with them, nothing else', () => {
  assert.deepEqual(titles(library(bob).items), ['bob-film', 'bob-song'])
  assert.deepEqual(titles(library(carol).items), ['bob-film', 'carol-song', 'owner-film'])
})

test('a person does not get who added an item', () => {
  assert.ok(library(bob).items.every((item) => !('addedBy' in item)))
  assert.ok(library(owner).items.some((item) => item.addedBy === 'bob'))
})

test('sharing a space with everyone lets a person see it', () => {
  access.set('music', 'everyone')
  try {
    assert.deepEqual(titles(library(bob).items), ['bob-film', 'bob-song', 'carol-song', 'owner-song'])
  } finally {
    access.set('music', 'owners')
  }
})

const spacesOf = (caller: JobCaller) => ((personalizer.personalize({jobs: [], settings: {library: defaultLibrarySettings({downloads: '/d', music: '/m', videos: '/v'}), outDir: '/d', proxy: ''}} as unknown as Snapshot, caller) as Snapshot).settings.library.spaces)

test('a person is listed only the spaces they may see or added something to', () => {
  const names = (caller: JobCaller) => spacesOf(caller).filter((space) => space.type === 'folder').map((space) => space.id).sort()
  // bob added to music and videos; carol is let into videos and added to music
  assert.deepEqual(names(bob), ['music', 'videos'])
  access.set('videos', {people: ['dave']})
  try {
    assert.deepEqual(names(carol), ['music'])
  } finally {
    access.set('videos', {people: ['carol']})
  }
  assert.deepEqual(names(owner), ['downloads', 'music', 'videos'])
})

test('smart spaces stay in a person\'s list, and no access value reaches them', () => {
  assert.ok(spacesOf(bob).some((space) => space.type === 'smart'))
  assert.ok(spacesOf(bob).every((space) => !('access' in space)))
})

test('an owner reads who sees each space', () => {
  const music = spacesOf(owner).find((space) => space.id === 'music')
  const videos = spacesOf(owner).find((space) => space.id === 'videos')
  assert.equal(music?.access, undefined)
  assert.deepEqual(videos?.access, {people: ['carol']})
})

test('a delta never carries a hidden item; one that moved out of sight is dropped', () => {
  const delta: LibraryDeltaPush = {type: 'libraryDelta', seq: 2, base: 1, items: index.snapshot().items, removedItems: ['x']}
  const seen = personalizer.personalize(delta, bob) as LibraryDeltaPush
  assert.deepEqual(titles(seen.items ?? []), ['bob-film', 'bob-song'])
  assert.ok(seen.removedItems?.includes('x'))
  assert.ok(!seen.removedItems?.includes(ids['bob-song.mp3']))
  assert.ok(seen.removedItems?.includes(ids['owner-song.mp3']))
})

test('a batch is filtered the same way', () => {
  const batch: LibraryBatchPush = {type: 'libraryBatch', seq: 2, index: 0, total: 1, items: index.snapshot().items}
  assert.deepEqual(titles((personalizer.personalize(batch, bob) as LibraryBatchPush).items), ['bob-film', 'bob-song'])
})

test('a library event is filtered, and the desktop person is not', () => {
  const event: PushEvent = {type: 'library', library: {...index.snapshot(), seq: 3}}
  assert.deepEqual(titles((personalizer.personalize(event, bob) as {library: LibrarySnapshot}).library.items), ['bob-film', 'bob-song'])
  const mine = personalizer.personalize(event, owner)
  assert.equal(mine, event)
})

test('problems about a space the person cannot see are not sent', () => {
  const snapshot = {...index.snapshot(), seq: 1, problems: [{space: 'music', message: 'The folder for Music is not available.'}, {space: 'downloads', message: 'The folder for Downloads is not available.'}]}
  const seen = personalizer.personalize(snapshot, bob) as LibrarySnapshot
  assert.deepEqual(seen.problems.map((problem) => problem.space), ['music'])
})

test('downloaded collections drop hidden items and vanish when nothing visible is left', () => {
  const made = index.saveCollection({name: 'Shared', itemIds: [ids['owner-song.mp3'], ids['bob-song.mp3']]})
  const only = index.saveCollection({name: 'Private', itemIds: [ids['owner-song.mp3']]})
  const asDownloaded = (id: string) => ({...index.collection(id), kind: 'album' as const})
  const snapshot = {...index.snapshot(), seq: 1, collections: [asDownloaded(made.id), asDownloaded(only.id)]}
  const seen = personalizer.personalize(snapshot, bob) as LibrarySnapshot
  assert.deepEqual(seen.collections.map((one) => [one.name, one.itemIds]), [['Shared', [ids['bob-song.mp3']]]])
  assert.equal((personalizer.personalize(snapshot, owner) as LibrarySnapshot).collections.length, 2)
})

test('a person\'s own playlist never lists an item that is hidden from them', async () => {
  const state = personalizer.view(bob)
  const list = state.saveCollection({name: 'Mine', itemIds: [ids['bob-song.mp3']]})
  const stored = states.get('bob')!
  stored.savePlaylist({...list, itemIds: [ids['bob-song.mp3'], ids['owner-song.mp3']]})
  const seen = personalizer.personalize({...index.snapshot(), seq: 1}, bob) as LibrarySnapshot
  assert.deepEqual(seen.collections.find((one) => one.id === list.id)?.itemIds, [ids['bob-song.mp3']])
})

test('a person cannot favorite or play an item hidden from them, as for an unknown one', () => {
  const view = personalizer.view(bob)
  assert.throws(() => view.setFavorite([ids['owner-song.mp3']], true), /no longer in your library/)
  assert.throws(() => view.setFavorite(['nope'], true), /no longer in your library/)
  assert.throws(() => view.recordPlayback(ids['owner-song.mp3'], 1, false), /no longer in your library/)
  assert.doesNotThrow(() => view.setFavorite([ids['bob-song.mp3']], true))
  assert.equal(view.itemOverlay(ids['owner-song.mp3']), undefined)
})

test('a finished download records who started it; the primary person\'s has no adder', async () => {
  const file = path.join(dir, 'Music', 'job-song.mp3')
  await fs.writeFile(file, 'job')
  const made = (owner: string | undefined, id: string) => ({id, owner, url: 'https://example.com/a', title: 'job', format: {type: 'audio'}, status: 'completed', file}) as never
  const entry = await index.addFile(file, {space: 'music', managed: true, job: made('bob', 'j1')})
  assert.equal(entry?.addedBy, 'bob')
  const primary = path.join(dir, 'Music', 'job-song2.mp3')
  await fs.writeFile(primary, 'job2')
  assert.equal((await index.addFile(primary, {space: 'music', managed: true, job: made(undefined, 'j2')}))?.addedBy, undefined)
})

test('a person\'s own change is a delta without hidden items', () => {
  const delta = personalizer.personalDelta(bob, {itemIds: [ids['bob-song.mp3'], ids['owner-song.mp3']]}, 7)
  assert.deepEqual(titles(delta.items ?? []), ['bob-song'])
})
