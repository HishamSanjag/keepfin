// Duplicate detection on a server only matches what the person may see: "already in your library" must not tell them what others hold.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {after, before, test} from 'node:test'
import {defaultLibrarySettings} from '../../shared/library.js'
import {LibraryIndex} from './index.js'

let dir: string
let index: LibraryIndex
const probe = {sourceId: 'youtube:abcdefghijk'}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-reach-'))
  const settings = defaultLibrarySettings({downloads: path.join(dir, 'Downloads'), music: path.join(dir, 'Music'), videos: path.join(dir, 'Videos')})
  for (const space of settings.spaces.filter((one) => one.type === 'folder')) await fs.mkdir(space.folder, {recursive: true})
  index = new LibraryIndex({file: path.join(dir, 'data', 'library.json'), artDir: path.join(dir, 'art'), ffmpeg: () => undefined, saveDelay: 10, pushDelay: 5, watch: false, analyse: false})
  await index.init()
  index.configure(settings)
  const file = path.join(dir, 'Music', 'held.mp3')
  await fs.writeFile(file, 'held')
  const job = {id: 'j1', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'held', format: {type: 'audio'}, status: 'completed', file} as never
  await index.addFile(file, {space: 'music', managed: true, job})
})
after(async () => {
  await index.close()
  await fs.rm(dir, {recursive: true, force: true})
})

test('without a limit the recording is found in any space', () => {
  assert.equal(index.findExisting(undefined, probe, 'audio')?.space, 'music')
  assert.equal(index.findExisting('music', probe)?.space, 'music')
})

test('a person who may not see that space finds nothing, as if it were not there', () => {
  const blind = () => false
  assert.equal(index.findExisting(undefined, probe, 'audio', blind), undefined)
  assert.equal(index.findExisting('music', probe, undefined, blind), undefined)
  assert.equal(index.findExisting(undefined, {sourceId: 'youtube:zzzzzzzzzzz'}, 'audio', blind), index.findExisting(undefined, {sourceId: 'youtube:zzzzzzzzzzz'}, 'audio'))
})

test('a person who may see it finds it', () => {
  assert.equal(index.findExisting(undefined, probe, 'audio', (entry) => entry.space === 'music')?.space, 'music')
  assert.equal(index.findExisting(undefined, probe, 'audio', (entry) => entry.space === 'videos'), undefined)
})

test('a downloaded collection is joined only in a space the person may add to', () => {
  const made = index.ensureCollection({url: 'https://www.youtube.com/playlist?list=PLabc123', name: 'Mix', kind: 'playlist', space: 'music'})
  assert.equal(index.ensureCollection({url: 'https://www.youtube.com/playlist?list=PLabc123', kind: 'playlist', space: 'music'}).id, made.id)
  const other = index.ensureCollection({url: 'https://www.youtube.com/playlist?list=PLabc123', kind: 'playlist', space: 'videos'}, (collection) => collection.space === 'videos')
  assert.notEqual(other.id, made.id)
  assert.equal(other.space, 'videos')
})
