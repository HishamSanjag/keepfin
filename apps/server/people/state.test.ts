import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {MAX_FAVORITES, MAX_PLAYLIST_ITEMS, PersonState} from './state.js'
import type {Collection} from '../../../packages/shared/library.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-person-'))
const list = (id: string, itemIds: string[] = []): Collection => ({id, name: id, kind: 'own', space: 'music', itemIds, seen: [], createdAt: 1, updatedAt: 1})
const fresh = (d: string) => {
  const state = new PersonState(d, 20)
  state.load()
  return state
}

test('favorites, plays and playlists survive a restart', () => {
  const d = dir()
  const a = fresh(d)
  a.setFavorite('x', true)
  a.recordPlayback('x', {position: 40, at: 5})
  a.savePlaylist(list('p', ['x', 'y']))
  a.close()
  const b = fresh(d)
  assert.equal(b.favorite('x'), true)
  assert.deepEqual(b.overlay('x'), {favorite: true, plays: 1, lastPlayedAt: 5, position: 40, watched: undefined})
  assert.deepEqual(b.playlists()[0].itemIds, ['x', 'y'])
  b.setFavorite('x', false)
  assert.equal(b.favorite('x'), false)
})

test('absent items read as defaults', () => {
  assert.deepEqual(fresh(dir()).overlay('nope'), {favorite: false, plays: 0, lastPlayedAt: undefined, position: undefined, watched: undefined})
})

test('writes are debounced and coalesce', async () => {
  const d = dir()
  const a = fresh(d)
  const file = path.join(d, 'state.json')
  a.setFavorite('a', true)
  a.setFavorite('b', true)
  assert.equal(existsSync(file), false)
  for (let tries = 0; tries < 100 && !existsSync(file); tries++) await delay(50)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).favorites, ['a', 'b'])
})

test('playback follows the library index rules', () => {
  const s = fresh(dir())
  const play = (position: number, finished = false, kind = 'audio', duration?: number) => s.recordPlayback('i', {position, finished, at: 9, kind, duration})
  play(10)
  assert.equal(s.overlay('i').plays, 0)
  play(31)
  play(60)
  assert.equal(s.overlay('i').plays, 1)
  play(2)
  play(31)
  assert.equal(s.overlay('i').plays, 2)
  play(100, true)
  assert.equal(s.overlay('i').position, undefined)
  assert.equal(s.overlay('i').plays, 2)
  play(35)
  assert.equal(s.overlay('i').plays, 3)
  s.recordPlayback('v', {position: 93, at: 1, kind: 'video', duration: 100})
  assert.equal(s.overlay('v').watched, true)
  s.recordPlayback('w', {position: 12.34, at: 1, kind: 'video', duration: 100})
  assert.deepEqual([s.overlay('w').watched, s.overlay('w').position], [undefined, 12.3])
  s.recordPlayback('w', {finished: true, at: 2, kind: 'video'})
  assert.equal(s.overlay('w').watched, true)
})

test('playlist operations keep order', () => {
  const s = fresh(dir())
  s.savePlaylist(list('p', ['a', 'b', 'c']))
  s.addToPlaylist('p', ['d', 'a', 'e'])
  assert.deepEqual(s.playlists()[0].itemIds, ['a', 'b', 'c', 'd', 'e'])
  s.addToPlaylist('p', ['z'], 1)
  assert.deepEqual(s.playlists()[0].itemIds, ['a', 'z', 'b', 'c', 'd', 'e'])
  s.reorderPlaylist('p', ['e', 'unknown', 'c'])
  assert.deepEqual(s.playlists()[0].itemIds, ['e', 'c', 'a', 'z', 'b', 'd'])
  s.removeFromPlaylist('p', ['c', 'b'])
  assert.deepEqual(s.playlists()[0].itemIds, ['e', 'a', 'z', 'd'])
  assert.throws(() => s.addToPlaylist('missing', ['a']))
  s.deletePlaylist('p')
  assert.equal(s.playlists().length, 0)
})

test('forgetItems clears favorites, plays and playlists', () => {
  const s = fresh(dir())
  s.setFavorite('a', true)
  s.recordPlayback('a', {position: 40, at: 1})
  s.savePlaylist(list('p', ['a', 'b']))
  s.forgetItems(['a'])
  assert.deepEqual(s.overlay('a'), {favorite: false, plays: 0, lastPlayedAt: undefined, position: undefined, watched: undefined})
  assert.deepEqual(s.playlists()[0].itemIds, ['b'])
})

test('sizes are bounded', () => {
  const s = fresh(dir())
  for (let i = 0; i < MAX_FAVORITES; i++) s.setFavorite(`f${i}`, true)
  assert.throws(() => s.setFavorite('over', true))
  s.setFavorite('f0', true)
  assert.throws(() => s.savePlaylist(list('big', Array.from({length: MAX_PLAYLIST_ITEMS + 1}, (_, i) => `i${i}`))))
  s.savePlaylist(list('p', ['a']))
  assert.throws(() => s.addToPlaylist('p', Array.from({length: MAX_PLAYLIST_ITEMS}, (_, i) => `n${i}`)))
  s.close()
})
