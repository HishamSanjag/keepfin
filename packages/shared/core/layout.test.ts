import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cardSize, readCardPrefs} from './layout.js'

test('layout adapter: card sizes and prefs', () => {
  assert.equal(cardSize('video', 360, 1), 200)
  assert.ok(cardSize('square', 1400, 1) > cardSize('square', 900, 1))
  assert.ok(cardSize('square', 900, 1, 's') < cardSize('square', 900, 1) && cardSize('square', 900, 1) < cardSize('square', 900, 1, 'l'))
  assert.deepEqual(readCardPrefs(undefined), {scale: 1, text: 'full'})
  assert.deepEqual(readCardPrefs({scale: 0.2, text: 'title'}), {scale: 0.8, text: 'title'})
})
