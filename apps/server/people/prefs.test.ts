import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {MAX_UI_KEYS, PersonPrefs, splitPatch} from './prefs.js'
import {defaultSettings} from '../../../packages/engine/settings.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-prefs-'))
const open = (d: string) => {
  const prefs = new PersonPrefs(d, 20)
  prefs.load()
  return prefs
}

test('splitPatch separates personal and server keys', () => {
  const {personal, server} = splitPatch({startPage: 'library', proxy: 'x', library: {crossfade: 3, enabled: false}, options: {embedChapters: true}})
  assert.deepEqual(personal, {startPage: 'library', library: {crossfade: 3}, options: {embedChapters: true}})
  assert.deepEqual(server, {proxy: 'x', library: {enabled: false}})
  assert.deepEqual(splitPatch(5), {personal: {}, server: {}})
})

test('apply keeps valid personal values only and survives a restart', () => {
  const d = dir()
  const a = open(d)
  a.apply({startPage: 'library', proxy: 'http://x', musicVideos: 'yes', library: {crossfade: 4, normalize: false, enabled: false}, pins: ['a', 'a', 'b'], ui: {theme: 'dark'}})
  a.close()
  const b = open(d)
  assert.deepEqual(b.get(), {settings: {startPage: 'library', library: {crossfade: 4, normalize: false}}, pins: ['a', 'b'], ui: {theme: 'dark'}})
  assert.equal(JSON.parse(readFileSync(path.join(d, 'prefs.json'), 'utf8')).version, 1)
  b.apply({ui: {theme: null}, library: {crossfade: 99}})
  assert.deepEqual(b.get().ui, {})
  assert.equal(b.get().settings.library && (b.get().settings.library as {crossfade: number}).crossfade, 4)
})

test('merge puts personal values over the server settings', () => {
  const p = open(dir())
  p.apply({startPage: 'library', defaultPreset: '720', library: {openWith: 'system'}})
  const server = defaultSettings('C:/x')
  const merged = p.merge(server)
  assert.equal(merged.startPage, 'library')
  assert.equal(merged.defaultPreset, '720')
  assert.equal(merged.library.openWith, 'system')
  assert.equal(merged.library.spaces.length, server.library.spaces.length)
  assert.equal(merged.proxy, server.proxy)
  assert.notEqual(server.startPage, 'x')
})

test('ui bounds are enforced', () => {
  const p = open(dir())
  p.apply({ui: {big: 'x'.repeat(5000), ok: 'y'}})
  assert.deepEqual(p.get().ui, {ok: 'y'})
  const many = Object.fromEntries(Array.from({length: MAX_UI_KEYS + 1}, (_, i) => [`k${i}`, 'v']))
  assert.throws(() => p.apply({ui: many}))
  assert.deepEqual(p.get().ui, {ok: 'y'})
})

test('writes coalesce', async () => {
  const d = dir()
  const p = open(d)
  p.apply({startPage: 'library'})
  p.apply({startPage: 'last'})
  const file = path.join(d, 'prefs.json')
  for (let tries = 0; tries < 100 && !existsSync(file); tries++) await delay(50)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).settings.startPage, 'last')
})
