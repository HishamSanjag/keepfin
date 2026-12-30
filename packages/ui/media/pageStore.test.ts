import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readPage, styleSection, toggleSection} from '../../shared/core/pages.js'

// Node has no localStorage of its own; what an earlier version saved is there before the store is read.
const saved = new Map<string, string>([
  ['keepfin-lib-view:films', '"list"'],
  ['keepfin-lib-sort:films', '"size"'],
  ['keepfin-lib-density:films', '"comfortable"'],
  ['keepfin-layout-home', JSON.stringify({page: 'home', sections: [{id: 'photos', visible: false, style: 'grid', canStyle: true}]})],
])
Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value), key: (index: number) => [...saved.keys()][index] ?? null, get length() { return saved.size }}})
const store = await import('./pageStore.js')
const {editPage, getPage, forgetPage, lockAllPages, resetAllPages, setPageLocked, sortPage, turnPage} = store
const listStyle = (style: 'grid' | 'list' | 'compact') => (state: ReturnType<typeof getPage>) => ({...state, list: {...state.list!, style}})

test('page store: a locked page does not change, sorting works all the same', () => {
  editPage('videos', false, undefined, listStyle('compact'))
  assert.equal(getPage('videos').list?.style, 'grid')
  sortPage('videos', false, undefined, {sort: 'title', reverse: true})
  assert.equal(getPage('videos').list?.sort, 'title')
  assert.equal(getPage('videos').locked, true)
  setPageLocked('videos', false, undefined, false)
  editPage('videos', false, undefined, listStyle('compact'))
  assert.equal(getPage('videos').list?.style, 'compact')
})

test('page store: a space follows its kind until it gets choices of its own', () => {
  setPageLocked('files', false, undefined, false)
  editPage('files', false, undefined, listStyle('compact'))
  assert.equal(getPage('files', false, 'clips').list?.style, 'compact')
  editPage('files', false, undefined, listStyle('list'))
  assert.equal(getPage('files', false, 'clips').list?.style, 'list')
  setPageLocked('files', false, 'clips', false)
  editPage('files', false, 'clips', listStyle('grid'))
  editPage('files', false, undefined, listStyle('compact'))
  assert.equal(getPage('files', false, 'clips').list?.style, 'grid')
})

test('page store: what an earlier version saved is taken over', () => {
  const films = getPage('files', false, 'films')
  assert.deepEqual([films.list?.style, films.list?.sort, films.list?.size, films.locked], ['list', 'size', 'l', true])
  assert.equal(getPage('home').sections.find((section) => section.id === 'photos')?.visible, false)
})

test('page store: resetting one page of a space leaves what an earlier version saved for its others', () => {
  setPageLocked('albums', false, 'films', false)
  forgetPage('albums', false, 'films')
  assert.equal(getPage('albums', false, 'films'), getPage('albums'))
  // Songs of the same space, not opened yet, still starts from the earlier order
  assert.equal(getPage('songs', false, 'films').list?.sort, 'size')
})

test('page store: undo and redo step through the changes of an unlocked page', () => {
  setPageLocked('library', false, undefined, false)
  const albums = () => getPage('library').sections.find((section) => section.id === 'albums')!
  const [shown, style] = [albums().visible, albums().style]
  editPage('library', false, undefined, (state) => styleSection(state, false, 'albums', 'list'))
  editPage('library', false, undefined, (state) => toggleSection(state, false, 'albums'))
  assert.deepEqual([albums().visible, albums().style], [!shown, 'list'])
  turnPage('library', false, undefined, 'undo')
  turnPage('library', false, undefined, 'undo')
  assert.deepEqual([albums().visible, albums().style], [shown, style])
  turnPage('library', false, undefined, 'redo')
  assert.equal(albums().style, 'list')
  setPageLocked('library', false, undefined, true)
  turnPage('library', false, undefined, 'undo')
  assert.equal(albums().style, 'list')
})

test('page store: all pages means the pages of single spaces too', () => {
  setPageLocked('files', false, 'clips', false)
  lockAllPages(true)
  assert.equal(getPage('files', false, 'clips').locked, true)
  assert.equal(getPage('videos').locked, true)
  resetAllPages()
  assert.equal(getPage('files', false, 'clips').list?.style, 'grid')
  assert.equal(getPage('files').list?.style, 'grid')
  assert.equal(getPage('files', false, 'films').list?.style, 'grid')
  assert.equal(getPage('home').sections.find((section) => section.id === 'photos')?.visible, readPage('home', false, undefined).sections.find((section) => section.id === 'photos')?.visible)
})
