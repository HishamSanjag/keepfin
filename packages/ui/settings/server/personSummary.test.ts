import assert from 'node:assert/strict'
import {test} from 'node:test'
import {summary} from './personSummary'

const none = {download: false, addFiles: false, delete: false, manageSpaces: false}

test('an owner can do everything', () => {
  assert.equal(summary({role: 'owner', permissions: none}), 'Can do everything.')
})

test('a person is described by what they may do', () => {
  assert.equal(summary({role: 'person', permissions: none}), 'Can watch and listen only.')
  assert.equal(summary({role: 'person', permissions: {...none, download: true, delete: true}}), 'Can download, delete files.')
})
