import {test} from 'node:test'
import assert from 'node:assert/strict'
import {freeUpConfirm, itemActions, itemPlace, linkRoute, linkWordsView, pauseDialog} from './places.js'

test('places adapter: an item\'s state, actions and the status words come from the core', () => {
  const s = itemPlace({fileHere: false, serverHolds: true}, 'this PC')
  assert.equal(s.kind, 'unreachable')
  assert.equal(s.line, 'On your server · connect to play')
  assert.equal(s.reason, 'Server off')
  const remove = itemActions({fileHere: true}, false, 'this PC').find((a) => a.id === 'remove')
  assert.equal(remove?.enabled, false)
  assert.equal(itemActions({fileHere: true, serverHolds: true}, false, 'this PC').find((a) => a.id === 'remove')?.enabled, true)
  // without a server Keep is greyed with its reason; with one (even before it holds the file) it is on
  assert.equal(itemActions({fileHere: true}, false, 'this PC').find((a) => a.id === 'keep')?.reason, 'Without a server, nothing is removed from this PC by itself.')
  assert.equal(itemActions({fileHere: true, withServer: true}, false, 'this PC').find((a) => a.id === 'keep')?.enabled, true)
  assert.equal(freeUpConfirm(13_314_398_618, true), 'Frees 12.4 GB. Files stay on your server and your other places.')
  assert.equal(linkRoute('http://home.tail1234.ts.net:8420'), 'tailscale')
  assert.equal(linkWordsView('offline', 'home', 'this PC').label, 'Server off · working on this PC')
  assert.equal(pauseDialog(12, '3.4 GB', 'this PC').primary, 'Get them, then pause')
})
