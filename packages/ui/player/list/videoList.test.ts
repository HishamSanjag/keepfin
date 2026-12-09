import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {LibraryItem} from '../../../shared/library.js'
import {allSections} from '../videoPrefs.js'
import {clampPanelWidth, maxPanelWidth} from './panelSize.js'
import {buildVideoList, listName, progressOf} from './videoListData.js'

const v = (id: string, extra: Partial<LibraryItem> = {}) => ({id, title: `T ${id}`, kind: 'video', space: 'videos', folder: 'Show', hasArt: true, duration: 100, addedAt: 0, ...extra}) as LibraryItem
const items = [
  v('a', {artist: 'Chan', addedAt: 5}),
  v('b', {artist: 'Chan', addedAt: 4, watched: true}),
  v('c', {artist: 'Other', addedAt: 3, position: 40, lastPlayedAt: 9}),
  v('d', {addedAt: 2, position: 10, lastPlayedAt: 20}),
  v('e', {addedAt: 1, missing: true}),
  v('song', {kind: 'audio', addedAt: 8}),
]
const byId = (id: string) => items.find((item) => item.id === id)
const build = (extra = {}) => buildVideoList({list: ['a', 'b', 'c', 'e'], currentId: 'a', nextId: 'b', name: 'Show', byId, all: items, sections: allSections, ...extra})

test('this list is numbered, marks playing, watched and next, and skips files that are gone', () => {
  const [list] = build()
  assert.equal(list.key, 'thisList')
  assert.equal(list.title, 'Show')
  assert.deepEqual(list.entries.map((e) => [e.id, e.number, e.state]), [['a', 1, 'playing'], ['b', 2, 'watched'], ['c', 3, undefined]])
  assert.equal(list.entries[2].progress, 0.4)
})

test('next is shown on the unwatched next video', () => {
  const [list] = build({nextId: 'c'})
  assert.equal(list.entries.find((e) => e.id === 'c')?.state, 'next')
})

test('more sections: continue by last played, same channel, recent; the current video and songs are left out', () => {
  const sections = build()
  assert.deepEqual(sections.map((s) => s.key), ['thisList', 'continue', 'sameChannel', 'recent'])
  assert.deepEqual(sections[1].entries.map((e) => e.id), ['d', 'c'])
  assert.deepEqual(sections[2].entries.map((e) => e.id), ['b'])
  assert.deepEqual(sections[3].entries.map((e) => e.id), ['b', 'c', 'd'])
})

test('an empty section is hidden and a switched-off one is not built', () => {
  const alone = buildVideoList({list: ['a'], currentId: 'a', name: 'x', byId, all: [items[0]], sections: allSections})
  assert.deepEqual(alone, [])
  const off = build({sections: {...allSections, continue: false, recent: false}})
  assert.deepEqual(off.map((s) => s.key), ['thisList', 'sameChannel'])
})

test('sections hold at most 12', () => {
  const many = Array.from({length: 30}, (_, n) => v(`m${n}`, {addedAt: n}))
  const sections = buildVideoList({list: [], currentId: 'x', name: 'x', byId: () => undefined, all: many, sections: {...allSections, thisList: false}})
  assert.equal(sections[0].entries.length, 12)
})

test('list name and progress', () => {
  assert.equal(listName({folder: 'A/B'}, 1), 'B')
  assert.equal(listName({folder: 'A/B'}, 5), 'This list')
  assert.equal(progressOf({position: 50, duration: 100, watched: false}), 0.5)
  assert.equal(progressOf({position: 50, duration: 100, watched: true}), 0)
  assert.equal(progressOf({duration: 100}), 0)
})

test('panel width: 260 minimum, half the player at most, never over 560', () => {
  assert.equal(clampPanelWidth(100, 1600), 260)
  assert.equal(clampPanelWidth(900, 1600), 560)
  assert.equal(clampPanelWidth(500, 800), 400)
  assert.equal(maxPanelWidth(1000), 500)
  assert.equal(maxPanelWidth(400), 260, 'a very narrow player still gets the minimum')
  assert.equal(clampPanelWidth(NaN, 1600), 260)
})
