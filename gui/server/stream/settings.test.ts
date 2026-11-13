import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {PlaybackStore} from './settings.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-playback-'))

test('defaults are 2 conversions and 10 GB, and the environment can change them', () => {
  assert.deepEqual(new PlaybackStore(dir(), {}).get(), {simultaneous: 2, cacheGb: 10})
  assert.deepEqual(new PlaybackStore(dir(), {KEEPFIN_TRANSCODES: '4', KEEPFIN_TRANSCODE_CACHE_GB: '50'}).get(), {simultaneous: 4, cacheGb: 50})
  assert.deepEqual(new PlaybackStore(dir(), {KEEPFIN_TRANSCODES: 'many', KEEPFIN_TRANSCODE_CACHE_GB: '0'}).get(), {simultaneous: 2, cacheGb: 10})
})

test('what the owner saves wins over the environment and survives a restart', () => {
  const d = dir()
  const store = new PlaybackStore(d, {KEEPFIN_TRANSCODES: '4'})
  store.set({cacheGb: 25})
  assert.deepEqual(store.get(), {simultaneous: 4, cacheGb: 25})
  store.set({simultaneous: 1})
  assert.deepEqual(new PlaybackStore(d, {KEEPFIN_TRANSCODES: '4'}).get(), {simultaneous: 1, cacheGb: 25})
  assert.deepEqual(store.limits(), {simultaneous: 1, cacheBytes: 25 * 1024 ** 3})
})

test('values out of range are refused with a plain message and change nothing', () => {
  const store = new PlaybackStore(dir(), {})
  assert.throws(() => store.set({simultaneous: 0}), /from 1 to 16/)
  assert.throws(() => store.set({simultaneous: 2.5}), /whole number/)
  assert.throws(() => store.set({cacheGb: 'big'}), /gigabytes/)
  assert.deepEqual(store.get(), {simultaneous: 2, cacheGb: 10})
})
