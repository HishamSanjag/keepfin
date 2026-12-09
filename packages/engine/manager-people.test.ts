// People on a server: a download with no chosen space goes to the person's own default, and never to a space they may not add to.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {FormatRequest} from '../shared/contracts.js'
import {stampFor} from '../shared/jobsFor.js'
import {DownloadManager} from './manager.js'
import type {PeopleRules} from './manager/people.js'
import {asPerson} from './manager/actor.js'
import {FakeEngine} from './fake-engine.js'

const audio: FormatRequest = {type: 'audio', target: 'mp3', quality: 'best'}
const video: FormatRequest = {type: 'video', codec: 'auto', container: 'mp4'}

async function setup(people: PeopleRules) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-people-'))
  const manager = new DownloadManager({
    store: path.join(dir, 'queue.json'),
    defaultOutDir: path.join(dir, 'downloads'),
    libraryFolders: {music: path.join(dir, 'Music'), videos: path.join(dir, 'Videos')},
    engine: new FakeEngine(),
    snapshotDelay: 5,
    progressInterval: 20,
    people,
  })
  await manager.init()
  return {manager, cleanup: async () => (await manager.close(), await fs.rm(dir, {recursive: true, force: true}))}
}

// mia has her own music space "mia-music" (and the shared "music" at View only); everyone else has what the library's routes say
const rules = (): PeopleRules => ({
  routesFor: (owner) => (owner === 'mia' ? {music: 'mia-music', other: 'mia-music'} : undefined),
  visibleFor: () => undefined,
  mayAdd: (owner, space) => (owner === 'mia' ? space === 'mia-music' : true),
})

test('a download with no space goes to the person\'s own default, not the library\'s', async () => {
  const f = await setup(rules())
  try {
    // the person's own space has to exist in the library for the default to be usable
    const spaces = f.manager.getSettings().library.spaces
    await f.manager.updateSettings({library: {spaces: [...spaces, {...spaces.find((space) => space.id === 'music')!, id: 'mia-music', name: 'Mia music', folder: path.join(os.tmpdir(), 'mia-music-folder')}]}})
    await asPerson(stampFor('mia', 'local'), () => f.manager.inspect('https://vimeo.com/1'))
    await f.manager.inspect('https://vimeo.com/2')
    await asPerson(stampFor('mia', 'local'), () => f.manager.enqueue('https://vimeo.com/1', video))
    await asPerson(stampFor('local', 'local'), () => f.manager.enqueue('https://vimeo.com/2', video))
    // the library's own Videos space is not hers: her video goes to her other route
    assert.deepEqual(f.manager.snapshot().jobs.map((job) => job.space), ['mia-music', 'videos'])
  } finally {
    await f.cleanup()
  }
})

test('a space the person may not add to is refused as one that is not theirs, whoever named it', async () => {
  const f = await setup(rules())
  try {
    await asPerson('mia', () => f.manager.inspect('https://vimeo.com/1'))
    await assert.rejects(asPerson('mia', () => f.manager.enqueue('https://vimeo.com/1', audio, undefined, 'music')), /Choose one of your spaces/)
    await assert.rejects(asPerson('mia', () => f.manager.enqueue('https://vimeo.com/1', audio, undefined, 'no-such-space')), /Choose one of your spaces/)
  } finally {
    await f.cleanup()
  }
})

test('a person with no space of their own is told to make one, never given the library\'s', async () => {
  const f = await setup({routesFor: () => undefined, visibleFor: () => undefined, mayAdd: (owner) => owner !== 'new'})
  try {
    await asPerson('new', () => f.manager.inspect('https://vimeo.com/1'))
    await assert.rejects(asPerson('new', () => f.manager.enqueue('https://vimeo.com/1', audio)), /no space to save to yet/)
    assert.equal(f.manager.snapshot().jobs.length, 0)
  } finally {
    await f.cleanup()
  }
})
