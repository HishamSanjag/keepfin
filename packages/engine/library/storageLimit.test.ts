import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isFull, noRoomMessage, ownFullMessage, refusal, sharedFullMessage} from './storageLimit.js'

const GB = 1024 ** 3

test('no limit never refuses; at or over the limit is full', () => {
  assert.equal(isFull(10 * GB, undefined), false)
  assert.equal(isFull(GB - 1, GB), false)
  assert.equal(isFull(GB, GB), true)
  assert.equal(isFull(2 * GB, GB), true)
})

test('your own library full says how much and what to do', () => {
  assert.equal(ownFullMessage(1.5 * GB, GB), 'Your library is full (1.5 GB of 1.0 GB). Delete something or ask an owner for more space.')
  assert.equal(refusal('amy', 'amy', () => GB, () => 2 * GB), ownFullMessage(2 * GB, GB))
})

test('adding to someone else\'s space counts against its owner, and does not tell you their numbers', () => {
  const limits: Record<string, number> = {bob: GB}
  const used: Record<string, number> = {amy: 100 * GB, bob: 2 * GB}
  assert.equal(refusal('amy', 'bob', (p) => limits[p], (p) => used[p]), sharedFullMessage)
  // amy is over nothing: she has no limit, so adding to her own space is fine whatever bob holds
  assert.equal(refusal('amy', 'amy', (p) => limits[p], (p) => used[p]), undefined)
  assert.equal(refusal('bob', 'amy', (p) => limits[p], (p) => used[p]), undefined)
})

test('usage is only read for a holder who has a limit', () => {
  let reads = 0
  assert.equal(refusal('a', 'b', () => undefined, () => (reads++, 0)), undefined)
  assert.equal(reads, 0)
})

test('a file of known size is refused when it would not fit, even while the person is under the limit', () => {
  const limitOf = () => 10 * GB
  const usedBy = () => 9 * GB
  assert.equal(refusal('a', 'a', limitOf, usedBy, GB), undefined)
  assert.equal(refusal('a', 'a', limitOf, usedBy, GB + 1), noRoomMessage(9 * GB, 10 * GB, GB + 1))
  assert.equal(refusal('b', 'a', limitOf, usedBy, 2 * GB), sharedFullMessage)
  // a download's size is not known beforehand: only a full library refuses it
  assert.equal(refusal('a', 'a', limitOf, usedBy), undefined)
})

test('a download with a known size asks for room; one without a size, or with nowhere to go, does not', async () => {
  const {sizeThatFits} = await import('../manager/people.js')
  const asked: unknown[][] = []
  const rules = {checkRoom: (...args: unknown[]) => void asked.push(args)} as never
  assert.equal(sizeThatFits(rules, 'bob', 'music-1', 5 * GB), 5 * GB)
  assert.deepEqual(asked, [['bob', 'music-1', 5 * GB]])
  assert.equal(sizeThatFits(rules, 'bob', 'music-1', undefined), undefined)
  assert.equal(sizeThatFits(rules, 'bob', undefined, GB), GB)
  assert.equal(asked.length, 1)
  assert.equal(sizeThatFits(undefined, undefined, 'music', GB), GB)
})
