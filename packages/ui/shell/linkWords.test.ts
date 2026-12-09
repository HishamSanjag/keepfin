import assert from 'node:assert/strict'
import test from 'node:test'
import type {ServerModeState} from '../../shared/serverMode'
import {hostOf, linkView, routeOf} from './linkWords'

const state = (url: string | undefined, status: ServerModeState['status']['state']): ServerModeState => ({
  connection: url ? {url, libraryId: 'l', addresses: [url]} : undefined,
  status: {state: status},
  notOnServer: [],
} as ServerModeState)

test('addresses are told apart by how they reach the server', () => {
  assert.equal(routeOf('http://192.168.1.10:8420'), 'home')
  assert.equal(routeOf('http://10.0.0.5:8420'), 'home')
  assert.equal(routeOf('http://172.20.1.1'), 'home')
  assert.equal(routeOf('http://nas.local:8420'), 'home')
  assert.equal(routeOf('http://nas:8420'), 'home')
  assert.equal(routeOf('http://home.tail1234.ts.net:8420'), 'tailscale')
  assert.equal(routeOf('http://100.101.1.2:8420'), 'tailscale')
  assert.equal(routeOf('http://100.63.1.2:8420'), 'web')
  assert.equal(routeOf('http://100.128.1.2:8420'), 'web')
  assert.equal(routeOf('http://localhost:8420'), 'pc')
  assert.equal(routeOf('http://127.0.0.1:8420'), 'pc')
  assert.equal(routeOf('https://keepfin.example.com'), 'web')
  assert.equal(routeOf('not a url'), 'web')
})

test('each state has its words and tone', () => {
  assert.deepEqual(linkView(state('http://192.168.1.10:8420', 'connected')), {kind: 'connected', short: 'Home server', long: 'Connected through your home network', tone: 'success', pause: 'Pause using the server', leave: 'Leave the server', forget: null})
  assert.equal(linkView(state('http://a.ts.net', 'connected')).short, 'Home server · Tailscale')
  assert.equal(linkView(state('http://127.0.0.1:8420', 'connected')).short, 'Home server · this PC')
  assert.equal(linkView(state('https://x.example.com', 'connected')).short, 'Home server')
  assert.equal(linkView(state('http://192.168.1.10', 'syncing')).short, 'Syncing…')
  assert.equal(linkView(state('http://192.168.1.10', 'offline')).short, 'Server off · working on this PC')
  assert.equal(linkView(state('http://192.168.1.10', 'offline')).tone, 'warning')
  assert.equal(linkView(state('http://192.168.1.10', 'signedOut')).short, 'Sign in again')
  assert.equal(linkView(state('http://192.168.1.10', 'removed')).tone, 'danger')
  assert.equal(linkView(state('http://192.168.1.10', 'removed')).forget, 'Forget the server')
  assert.equal(linkView(state('http://192.168.1.10', 'paused')).short, 'Paused')
  assert.equal(linkView(state('http://192.168.1.10', 'paused')).pause, null)
})

test('no connection, or a library not yet the server’s, is This PC', () => {
  assert.equal(linkView(undefined).short, 'This PC')
  assert.equal(linkView(state(undefined, 'idle')).kind, 'none')
  assert.equal(linkView(state('http://192.168.1.10', 'idle')).kind, 'none')
  assert.equal(linkView(undefined).tone, 'muted')
})

test('the host drops the scheme', () => {
  assert.equal(hostOf('http://192.168.1.10:8420'), '192.168.1.10:8420')
})
