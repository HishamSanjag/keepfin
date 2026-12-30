import {test} from 'node:test'
import assert from 'node:assert/strict'
import {placeOf} from './places.js'
import {normalizePrefs} from './sidebarPrefs.js'

test('places: every page lights one row', () => {
  assert.equal(placeOf('Home', {type: 'home'}, 'songs'), 'Home')
  assert.equal(placeOf('Library', {type: 'home'}, 'all'), 'Library')
  assert.equal(placeOf('Library', {type: 'home'}, 'albums'), 'Music')
  assert.equal(placeOf('Library', {type: 'album', key: 'x'}, 'all'), 'Music')
  assert.equal(placeOf('Library', {type: 'space', id: 'x'}, 'all'), 'own')
  assert.equal(placeOf('Settings', {type: 'home'}, 'all'), undefined)
})

test('places: a sidebar arranged before the new places existed keeps its order and gets them beside the Library', () => {
  const prefs = normalizePrefs({nav: ['Downloads', 'Library', 'Search', 'Home'], hiddenNav: ['Search', 'Home']})
  assert.deepEqual(prefs.nav, ['Downloads', 'Library', 'Music', 'Videos', 'Photos', 'Playlists', 'Home'])
  assert.deepEqual(prefs.hiddenNav, ['Home'])
  assert.deepEqual(normalizePrefs(undefined).nav[0], 'Home')
})
