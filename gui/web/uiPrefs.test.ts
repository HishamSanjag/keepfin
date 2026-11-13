import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createUiPrefs, isSynced} from './uiPrefs.js'

const memory = () => {
  const data = new Map<string, string>()
  return {data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v)}
}

test('outside a server everything stays in this browser, as before', async () => {
  const storage = memory()
  const calls: unknown[] = []
  const prefs = createUiPrefs({server: false, storage, fetch: (async (...args: unknown[]) => void calls.push(args)) as unknown as typeof fetch})
  await prefs.load()
  prefs.setItem('keepfin-theme', 'light')
  assert.equal(storage.data.get('keepfin-theme'), 'light')
  assert.equal(prefs.getItem('keepfin-theme'), 'light')
  assert.equal(calls.length, 0)
})

test('on a server the person\'s choices load first and writes go out in one delayed patch', async () => {
  const storage = memory()
  const calls: {url: string; init?: RequestInit}[] = []
  const send = (async (url: string, init?: RequestInit) => {
    calls.push({url, init})
    return init?.method === 'PATCH' ? new Response('{}') : new Response(JSON.stringify({ui: {'keepfin-theme': 'dark', other: 'x'}}))
  }) as unknown as typeof fetch
  const prefs = createUiPrefs({server: true, storage, fetch: send})
  await prefs.load()
  assert.equal(prefs.getItem('keepfin-theme'), 'dark')
  assert.equal(prefs.getItem('other'), null)
  prefs.setItem('keepfin-theme', 'light')
  prefs.setItem('keepfin-scale', '120')
  prefs.setItem('keepfin-player-v2', 'device only')
  assert.equal(prefs.getItem('keepfin-theme'), 'light')
  assert.equal(storage.data.get('keepfin-player-v2'), 'device only')
  assert.equal(storage.data.has('keepfin-theme'), false)
  assert.equal(calls.length, 1)
  await new Promise((resolve) => setTimeout(resolve, 650))
  assert.equal(calls.length, 2)
  assert.equal(calls[1].init?.method, 'PATCH')
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), {ui: {'keepfin-theme': 'light', 'keepfin-scale': '120'}})
})

test('a failed load leaves the defaults and never throws', async () => {
  const prefs = createUiPrefs({server: true, storage: memory(), fetch: (async () => {
    throw new Error('offline')
  }) as unknown as typeof fetch})
  await prefs.load()
  assert.equal(prefs.getItem('keepfin-theme'), null)
})

test('only appearance and layout keys are personal', () => {
  assert.equal(isSynced('keepfin-lib-density:music'), true)
  assert.equal(isSynced('keepfin-update-skipped'), false)
  assert.equal(isSynced('keepfin-equalizer'), false)
})
