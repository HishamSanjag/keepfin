import assert from 'node:assert/strict'
import {test} from 'node:test'
import {holdings, summary} from './personSummary'

const none = {download: false, upload: false}

test('an owner runs the server', () => {
  assert.match(summary({role: 'owner', permissions: none}), /^Runs the server/)
})

test('a member is described by what they may do', () => {
  assert.equal(summary({role: 'person', permissions: none}), 'Can watch and listen only.')
  assert.equal(summary({role: 'person', permissions: {download: true, upload: false}}), 'Can download from links.')
  assert.equal(summary({role: 'person', permissions: {download: true, upload: true}}), 'Can download from links and upload files.')
})

test('what a person holds is counted in items and size', () => {
  const size = (bytes: number) => `${bytes} B`
  assert.equal(holdings({}, size), 'No items yet')
  assert.equal(holdings({items: 1, bytes: 5}, size), '1 item · 5 B')
  assert.equal(holdings({items: 1200, bytes: 9}, size), `${(1200).toLocaleString()} items · 9 B`)
})
