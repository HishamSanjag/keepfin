import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Throttle} from './throttle.js'

const MIN = 60_000

test('five failures block for 15 minutes, then it opens again', () => {
  let now = 0
  const t = new Throttle({now: () => now})
  for (let i = 0; i < 4; i++) t.fail('a')
  assert.equal(t.allow('a'), true)
  t.fail('a')
  assert.equal(t.allow('a'), false)
  assert.equal(t.allow('b'), true)
  now += 15 * MIN - 1
  assert.equal(t.allow('a'), false)
  now += 1
  assert.equal(t.allow('a'), true)
})

test('the block doubles with each round, up to 24 hours', () => {
  let now = 0
  const t = new Throttle({now: () => now})
  const round = () => {
    for (let i = 0; i < 5; i++) t.fail('a')
    const wait = t.retryAfterMs('a')
    now += wait
    return wait
  }
  assert.equal(round(), 15 * MIN)
  assert.equal(round(), 30 * MIN)
  assert.equal(round(), 60 * MIN)
  for (let i = 0; i < 10; i++) round()
  assert.equal(round(), 24 * 60 * MIN)
})

test('failures older than 15 minutes do not count, and a success clears the key', () => {
  let now = 0
  const t = new Throttle({now: () => now})
  for (let i = 0; i < 4; i++) t.fail('a')
  now += 16 * MIN
  t.fail('a')
  assert.equal(t.allow('a'), true)
  for (let i = 0; i < 4; i++) t.fail('a')
  t.succeed('a')
  t.fail('a')
  assert.equal(t.allow('a'), true)
})

test('memory stays bounded', () => {
  const t = new Throttle()
  for (let i = 0; i < 10_050; i++) t.fail(`k${i}`)
  assert.equal((t as unknown as {entries: Map<string, unknown>}).entries.size, 10_000)
})
