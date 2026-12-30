import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  addSection,
  fittingColumns,
  isDefaultPage,
  listPage,
  lookNow,
  lookPages,
  moveSection,
  pageChoices,
  readLookCode,
  readPage,
  resetPage,
  sectionStyles,
  sizeSection,
  stepSection,
  styleSection,
  toggleColumn,
  toggleSection,
  writeLookCode,
} from './pages.js'

test('pages adapter: nothing saved gives a finished, locked page', () => {
  const home = readPage('home', false, undefined)
  assert.equal(home.locked, true)
  assert.equal(home.sections[0].id, 'downloading')
  assert.equal(home.list, undefined)
  assert.ok(isDefaultPage(home, false))
  assert.equal(readPage('songs', false, undefined).list?.style, 'table')
  // a phone has no room for columns
  assert.equal(readPage('songs', true, undefined).list?.style, 'list')
})

test('pages adapter: a layout saved by an earlier version keeps its order', () => {
  const old = {page: 'home', sections: [{id: 'photos', visible: false, style: 'grid', canStyle: true}, {id: 'continue', visible: true, style: 'row', canStyle: true}]}
  const home = readPage('home', false, old)
  const order = home.sections.map((s) => s.id)
  assert.ok(order.indexOf('photos') < order.indexOf('continue'))
  assert.deepEqual(home.sections.find((s) => s.id === 'photos'), {id: 'photos', visible: false, style: 'grid', size: 'm'})
})

test('pages adapter: section edits come back as whole pages and survive a save', () => {
  let library = readPage('library', false, undefined)
  library = toggleSection(library, false, 'photos')
  library = styleSection(library, false, 'albums', 'grid')
  library = sizeSection(library, false, 'albums', 'l')
  library = moveSection(library, false, 'artists', 'playlists', false)
  library = stepSection(library, false, 'collections', -1)
  library = addSection(library, false, 'playlist:road')
  assert.equal(library.sections[0].id, 'playlist:road')
  assert.deepEqual(library.sections.find((s) => s.id === 'albums'), {id: 'albums', visible: true, style: 'grid', size: 'l'})
  assert.deepEqual(readPage('library', false, JSON.parse(JSON.stringify(library))), library)
  assert.ok(isDefaultPage(resetPage(library, false), false))
  assert.ok(sectionStyles('library', 'albums').length > 2)
  assert.equal(sectionStyles('home', 'downloading').length, 0)
})

test('pages adapter: how a list shows, and the columns that fit', () => {
  const songs = readPage('songs', false, undefined)
  assert.equal(listPage(songs, false, {style: 'compact', sort: 'plays', reverse: true}).list?.sort, 'plays')
  // a choice the page does not have leaves its default
  assert.equal(listPage(songs, false, {sort: 'count'}).list?.sort, 'title')
  const more = toggleColumn(songs, false, 'quality')
  assert.ok(more.list?.columns.includes('quality'))
  assert.deepEqual(fittingColumns(['album', 'added', 'length'], 300, 200), ['length'])
  assert.deepEqual(fittingColumns(['album', 'added', 'length'], 900, 200), ['album', 'added', 'length'])
  assert.ok(pageChoices('songs', false).columns.some((column) => column.id === 'album'))
})

test('pages adapter: looks and look codes', () => {
  assert.equal(lookNow(lookPages('video', false), false), 'video')
  const pages = lookPages('compact', false).map((page) => (page.page === 'home' ? addSection(page, false, 'playlist:mine') : page))
  assert.equal(lookNow(pages, false), undefined)
  const code = writeLookCode(false, {mode: 'dark', dark: 'pine'}, {scale: 1.1, text: 'title'}, pages)
  assert.match(code, /^KF1-[\w-]+$/)
  const read = readLookCode(` ${code}\n`, false)
  assert.deepEqual(read?.theme, {mode: 'dark', dark: 'pine'})
  assert.deepEqual(read?.cards, {scale: 1.1, text: 'title'})
  assert.equal(lookNow(read!.pages, false), 'compact')
  assert.equal(readLookCode('hello', false), undefined)
})
