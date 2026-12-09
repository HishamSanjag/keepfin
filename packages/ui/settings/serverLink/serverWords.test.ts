import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {ServerModeState} from '../../../shared/serverMode'
import {checkAddress, stateLine} from './serverWords'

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

test('the state line names what is left to do', () => {
  assert.equal(stateLine(linked('connected')), 'Connected')
  assert.equal(stateLine(linked('syncing', {pending: 1})), 'Syncing… · 1 file to go')
  assert.equal(stateLine(linked('offline')), 'Server off · working on this PC')
  assert.equal(stateLine(linked('paused')), 'Paused · this PC works on its own')
})
