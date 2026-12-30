import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frameOptions, placeOn, readFrame, readLook, START_LOOK} from './windowFrame.js'

const screen = {x: 0, y: 0, width: 1920, height: 1080}

test('window frame: a saved place is used while it is on a screen', () => {
  const bounds = {x: 200, y: 100, width: 1200, height: 800}
  assert.deepEqual(placeOn(bounds, [screen]), bounds)
  // the second screen is gone: the size stays, the system chooses the place
  assert.deepEqual(placeOn({...bounds, x: 2400}, [screen]), {width: 1200, height: 800})
  assert.deepEqual(placeOn({...bounds, x: 2400}, [screen, {...screen, x: 1920}]), {...bounds, x: 2400})
  assert.ok(placeOn(undefined, [screen]).width)
})

test('window frame: only colours and a sane height are taken from the page', () => {
  assert.deepEqual(readLook({floor: '#0a0b0e', text: '#ffffff', dark: false, height: 52}), {floor: '#0a0b0e', text: '#ffffff', dark: false, height: 52})
  for (const bad of [undefined, null, {}, {floor: 'red', text: '#ffffff', height: 52}, {floor: '#0a0b0e', text: '#ffffff', height: 4000}, {floor: '#0a0b0e', text: '#ffffff', height: 51.5}]) assert.equal(readLook(bad), undefined)
})

test('window frame: an unreadable file gives the first start', () => {
  assert.deepEqual(readFrame('nonsense'), {look: START_LOOK})
  assert.deepEqual(readFrame(JSON.stringify({bounds: {x: 1, y: 2, width: -5, height: 3}, maximized: true})), {bounds: undefined, maximized: true, look: START_LOOK})
})

test('window frame: the buttons are the system’s own on both systems', () => {
  assert.ok(frameOptions('win32', START_LOOK).titleBarOverlay)
  assert.ok(frameOptions('darwin', START_LOOK).trafficLightPosition)
})
