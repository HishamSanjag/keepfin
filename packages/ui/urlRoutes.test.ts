import assert from 'node:assert/strict'
import test from 'node:test'
import {layerOf, layerPath, pageOf, pathOf, sameLayer, type Layer, type RoutePage} from './urlRoutes'

test('every page has an address that leads back to it', () => {
  const pages: RoutePage[] = [
    {tab: 'Home'},
    {tab: 'Search'},
    {tab: 'Downloads'},
    {tab: 'Settings', group: 'account'},
    {tab: 'Settings', listing: true},
    {tab: 'Library', view: {type: 'home'}, filter: 'all'},
    {tab: 'Library', view: {type: 'home'}, filter: 'albums'},
    {tab: 'Library', view: {type: 'space', id: 'music'}, filter: 'all'},
    {tab: 'Library', view: {type: 'album', key: 'Radiohead — OK Computer / 1997'}, filter: 'all'},
    {tab: 'Library', view: {type: 'trash'}, filter: 'all'},
    {tab: 'Library', view: {type: 'musicVideos'}, filter: 'all'},
  ]
  for (const page of pages) {
    const [pathname, search] = pathOf(page).split('?')
    assert.deepEqual(pageOf(pathname, search ? `?${search}` : ''), page, pathOf(page))
  }
})

test('the addresses read like the pages', () => {
  assert.equal(pathOf({tab: 'Settings', group: 'people'}), '/settings/people')
  assert.equal(pathOf({tab: 'Library', view: {type: 'artist', key: 'AC/DC'}}), '/library/artist/AC%2FDC')
  assert.equal(pathOf({tab: 'Library', view: {type: 'home'}, filter: 'videos'}), '/library?filter=videos')
})

test('the bare address, unknown addresses and broken ones leave the start page to decide', () => {
  assert.equal(pageOf('/'), undefined)
  assert.equal(pageOf('/nowhere'), undefined)
  assert.equal(pageOf('/library/album'), undefined)
  assert.equal(pageOf('/library/%E0%A4%A'), undefined)
  assert.deepEqual(pageOf('/library', '?filter=bogus'), {tab: 'Library', view: {type: 'home'}, filter: 'all'})
})

test('a video, a photo and the full player have addresses that lead back to them', () => {
  const layers: Layer[] = [{kind: 'video', id: 'a b/c'}, {kind: 'musicVideo', id: 's1'}, {kind: 'image', id: 'p1'}, {kind: 'player'}]
  for (const layer of layers) assert.deepEqual(layerOf(layerPath(layer)), layer)
  assert.equal(layerPath({kind: 'video', id: 'x'}), '/watch/x')
  assert.equal(layerOf('/home'), undefined)
  assert.equal(layerOf('/watch'), undefined)
  assert.equal(layerOf('/watch/%E0%A4%A'), undefined)
  assert.equal(pageOf('/watch/x'), undefined, 'a layer address is not a page')
  assert.ok(sameLayer({kind: 'video', id: 'x'}, {kind: 'video', id: 'x'}))
  assert.ok(!sameLayer({kind: 'video', id: 'x'}, undefined))
  assert.ok(sameLayer(undefined, undefined))
})
