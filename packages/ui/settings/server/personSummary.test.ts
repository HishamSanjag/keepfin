import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gbText, holdings, limitFromGb, storageText, summary} from './personSummary'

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

test('a limit reads as "used of limit", and a person without one as no limit', () => {
  const size = (bytes: number) => `${bytes / 1024 ** 3} GB`
  assert.equal(storageText({bytes: 2 * 1024 ** 3}, size), 'No limit')
  assert.equal(storageText({bytes: 2 * 1024 ** 3, storageLimit: 10 * 1024 ** 3}, size), '2 GB of 10 GB')
})

test('the size field is in gigabytes: empty is no limit, and nonsense is refused', () => {
  assert.equal(limitFromGb(''), null)
  assert.equal(limitFromGb('  '), null)
  assert.equal(limitFromGb('5'), 5 * 1024 ** 3)
  assert.equal(limitFromGb('0,5'), 512 * 1024 ** 2)
  for (const bad of ['0', '-1', 'ten', '1e3', '5 GB', '99999999999']) assert.equal(limitFromGb(bad), undefined, bad)
  assert.equal(gbText(undefined), '')
  assert.equal(gbText(10 * 1024 ** 3), '10')
  assert.equal(gbText(512 * 1024 ** 2), '0.5')
})