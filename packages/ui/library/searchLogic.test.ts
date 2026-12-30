import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Collection, LibraryItem} from '../../shared/library.js'
import {closeness, searchFor, searchPool, topOf} from './searchLogic.js'

const song = (title: string, artist: string, album = '') => ({id: `${artist}/${title}`, title, artist, album, kind: 'audio', size: 1, addedAt: 0, folder: '', space: 'music', path: ''}) as unknown as LibraryItem
const pool = searchPool(
  [song('Drift', 'Nora Vale', 'Tides'), song('Tides of March', 'The Marchers', 'Field Notes'), song('Low tide', 'Mira Halden', 'Low Tide Hours'), song('Héllo', 'Mira Halden', 'Low Tide Hours')],
  [{id: 'p', name: 'Tide songs', kind: 'own', itemIds: []} as unknown as Collection],
)

test('search: names that fit better come first', () => {
  assert.equal(closeness('Tides', 'tides'), 4)
  assert.equal(closeness('Tides of March', 'tid'), 3)
  assert.equal(closeness('Low tide', 'tid'), 2)
  assert.equal(closeness('Riptide', 'tid'), 1)
  assert.deepEqual(searchFor(pool, 'tide')?.songs.map((item) => item.title), ['Tides of March', 'Low tide', 'Drift', 'Héllo'])
})

test('search: accents and capitals do not matter, and nothing typed finds nothing', () => {
  assert.equal(searchFor(pool, 'HELLO')?.songs.length, 1)
  assert.equal(searchFor(pool, '  '), undefined)
})

test('search: the top result is what was most likely meant', () => {
  const top = (query: string) => topOf(searchFor(pool, query)!, query)
  assert.equal(top('mira halden')?.type, 'artist')
  assert.equal(top('tides')?.type, 'album')
  assert.equal(top('tide songs')?.type, 'playlist')
  assert.equal(top('drift')?.type, 'item')
})

test('search: a video with the very name comes before a song that only holds the word', () => {
  const video = {...song('Storm', 'North Films'), kind: 'video', space: 'videos', id: 'storm'} as LibraryItem
  const found = searchFor(searchPool([song('After the storm', 'Mira Halden'), video], []), 'storm')!
  const top = topOf(found, 'storm')
  assert.equal(top?.type === 'item' && top.item.id, 'storm')
})
