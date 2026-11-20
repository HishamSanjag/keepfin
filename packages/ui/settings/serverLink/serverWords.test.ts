import assert from 'node:assert/strict'
import {test} from 'node:test'
import {idleServerState, type ServerModeState} from '../../../shared/serverMode'
import {checkAddress, chipFor, stateLine} from './serverWords'

const linked = (state: ServerModeState['status']['state'], extra: Partial<ServerModeState['status']> = {}): ServerModeState => ({
  connection: {url: 'http://192.168.1.10:8420', personName: 'Hisham', libraryId: 'lib', addresses: ['http://192.168.1.10:8420']},
  status: {state, ...extra},
  notOnServer: [],
})

test('addresses are checked in plain words', () => {
  assert.equal(checkAddress('192.168.1.10:8420').url, 'http://192.168.1.10:8420')
  assert.equal(checkAddress(' https://keepfin.example.com/ ').url, 'https://keepfin.example.com')
  assert.match(checkAddress('').error ?? '', /Enter the address/)
  assert.match(checkAddress('ftp://home').error ?? '', /does not look right/)
  assert.match(checkAddress('http://').error ?? '', /does not look right/)
})

test('the header chip speaks only when something needs saying', () => {
  assert.equal(chipFor(idleServerState), null)
  assert.equal(chipFor(linked('connected')), null)
  assert.equal(chipFor(linked('idle')), null)
  assert.equal(chipFor(linked('offline'))?.label, 'Server offline · working on this PC')
  assert.equal(chipFor(linked('syncing'))?.label, 'Syncing…')
  assert.equal(chipFor(linked('removed'))?.label, 'Removed from the server')
  assert.equal(chipFor(linked('signedOut'))?.label, 'Sign in to the server again')
})

test('the state line names what is left to do', () => {
  assert.equal(stateLine(linked('connected')), 'Connected')
  assert.equal(stateLine(linked('syncing', {pending: 1})), 'Syncing… · 1 file to go')
  assert.equal(stateLine(linked('offline')), 'Server offline · working on this PC')
})
