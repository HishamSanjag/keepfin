import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {BROWSER_LIFETIME_MS, Sessions, clearCookie, readCookie, sessionCookie} from './sessions.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-sessions-'))
const info = {kind: 'browser' as const, label: 'Firefox', address: '10.0.0.2'}
const HOUR = 3600_000

test('a token looks up its person and only its hash is stored', () => {
  const d = dir()
  const sessions = new Sessions({dir: d})
  const token = sessions.create('p1', info)
  assert.match(token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(sessions.lookup(token)?.personId, 'p1')
  assert.equal(sessions.lookup('nope'), undefined)
  assert.ok(!readFileSync(path.join(d, 'sessions.json'), 'utf8').includes(token))
  assert.equal(new Sessions({dir: d}).lookup(token)?.personId, 'p1')
})

test('browser sessions slide for 30 days and then expire', () => {
  let now = 1_000_000
  const sessions = new Sessions({dir: dir(), now: () => now})
  const token = sessions.create('p1', info)
  now += BROWSER_LIFETIME_MS - HOUR
  assert.ok(sessions.lookup(token))
  now += BROWSER_LIFETIME_MS - HOUR
  assert.ok(sessions.lookup(token), 'the earlier use extended it')
  now += BROWSER_LIFETIME_MS + 1
  assert.equal(sessions.lookup(token), undefined)
  assert.equal(sessions.list('p1').length, 0)
})

test('the refresh is written at most once an hour', () => {
  let now = 5_000_000
  const sessions = new Sessions({dir: dir(), now: () => now})
  const token = sessions.create('p1', info)
  now += 10 * 60_000
  sessions.lookup(token)
  assert.equal(sessions.list('p1')[0].lastSeen, 5_000_000)
  now += HOUR
  sessions.lookup(token)
  assert.equal(sessions.list('p1')[0].lastSeen, now)
})

test('device tokens never expire', () => {
  let now = 1
  const sessions = new Sessions({dir: dir(), now: () => now})
  const token = sessions.create('p1', {...info, kind: 'device'})
  now += BROWSER_LIFETIME_MS * 10
  assert.equal(sessions.lookup(token)?.kind, 'device')
})

test('revoke, revokeAll and revokePerson sign people out', () => {
  const sessions = new Sessions({dir: dir()})
  const a = sessions.create('p1', info)
  const b = sessions.create('p1', info)
  const c = sessions.create('p2', info)
  sessions.revoke(sessions.list('p1')[0].id)
  assert.equal(sessions.lookup(a), undefined)
  assert.ok(sessions.lookup(b))
  sessions.revokeAll('p1')
  assert.equal(sessions.lookup(b), undefined)
  assert.ok(sessions.lookup(c))
  sessions.revokePerson('p2')
  assert.equal(sessions.lookup(c), undefined)
})

test('cookie helpers', () => {
  assert.equal(sessionCookie('abc', {secure: false, maxAgeSeconds: 60}), 'keepfin_session=abc; HttpOnly; SameSite=Strict; Path=/; Max-Age=60')
  assert.ok(sessionCookie('abc', {secure: true, maxAgeSeconds: 60}).endsWith('; Secure'))
  assert.match(clearCookie(), /^keepfin_session=;.*Max-Age=0/)
  assert.equal(readCookie('a=1; keepfin_session=tok_en-1; b=2'), 'tok_en-1')
  assert.equal(readCookie('a=1'), undefined)
  assert.equal(readCookie(undefined), undefined)
})
