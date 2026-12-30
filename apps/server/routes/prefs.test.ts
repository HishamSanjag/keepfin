import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {Accounts} from '../accounts.js'
import {Sessions} from '../sessions.js'
import {createServer, type HostLike} from '../http.js'
import {MAX_UI_KEYS, PersonPrefs} from '../people/prefs.js'

const host: HostLike = {
  async handle() {
    return {ok: true}
  },
  async media() {
    return new Response('')
  },
  async mediaName() {
    return undefined
  },
  async importCookiesFile() {
    return {}
  },
}

let dir: string
let app: ReturnType<typeof createServer>
let base: string
let owner = ''
let member = ''
const stores = new Map<string, PersonPrefs>()

const call = (method: string, url: string, cookie: string, body?: unknown, origin: string | null = base) =>
  fetch(base + url, {
    method,
    headers: {...(origin ? {Origin: origin} : {}), cookie, ...(body !== undefined ? {'Content-Type': 'application/json'} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-prefs-'))
  const web = path.join(dir, 'web')
  mkdirSync(web)
  writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  const people = {
    remove() {},
    forPerson(id: string) {
      if (!stores.has(id)) stores.set(id, new PersonPrefs(path.join(dir, id), 10_000))
      return {prefs: stores.get(id)!}
    },
  }
  mkdirSync(path.join(dir, 'x'), {recursive: true})
  app = createServer({host, accounts: new Accounts({dir}), sessions: new Sessions({dir}), webRoot: web, dataDir: dir, version: '1', setupCode: 'abc12345', people})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  const setup = await fetch(base + '/api/v1/setup', {method: 'POST', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Boss', password: 'boss-password-1', code: 'abc12345'})})
  owner = cookieOf(setup)
  await call('POST', '/api/v1/people', owner, {name: 'Sam', password: 'sam-password-1', role: 'person', permissions: {}})
  member = cookieOf(await call('POST', '/api/v1/signin', '', {name: 'Sam', password: 'sam-password-1'}))
})
after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

test('needs a signed-in person', async () => {
  assert.equal((await call('GET', '/api/v1/prefs', '')).status, 401)
  assert.equal((await call('PATCH', '/api/v1/prefs', '', {ui: {a: 'b'}})).status, 401)
})

test('a change needs the page origin and a ui object', async () => {
  assert.equal((await call('PATCH', '/api/v1/prefs', owner, {ui: {a: 'b'}}, null)).status, 403)
  assert.equal((await call('PATCH', '/api/v1/prefs', owner, {ui: {a: 'b'}}, 'http://evil.example')).status, 403)
  assert.equal((await call('PATCH', '/api/v1/prefs', owner, {ui: 'x'})).status, 400)
  assert.equal((await call('PATCH', '/api/v1/prefs', owner, {})).status, 400)
  assert.equal((await call('DELETE', '/api/v1/prefs', owner)).status, 405)
})

test('round trip keeps each person apart; null removes a key', async () => {
  const first = await call('PATCH', '/api/v1/prefs', owner, {ui: {'keepfin-theme': 'light', 'keepfin-scale': '120'}})
  assert.deepEqual((await first.json()).ui, {'keepfin-theme': 'light', 'keepfin-scale': '120'})
  assert.deepEqual((await (await call('GET', '/api/v1/prefs', member)).json()).ui, {})
  await call('PATCH', '/api/v1/prefs', member, {ui: {'keepfin-theme': 'dark'}})
  const removed = await call('PATCH', '/api/v1/prefs', owner, {ui: {'keepfin-scale': null}})
  assert.deepEqual((await removed.json()).ui, {'keepfin-theme': 'light'})
  assert.deepEqual((await (await call('GET', '/api/v1/prefs', member)).json()).ui, {'keepfin-theme': 'dark'})
})

test('limits: too many keys is refused, oversized values are ignored', async () => {
  const many = Object.fromEntries(Array.from({length: MAX_UI_KEYS + 1}, (_, i) => [`k${i}`, 'v']))
  assert.equal((await call('PATCH', '/api/v1/prefs', member, {ui: many})).status, 400)
  const big = await call('PATCH', '/api/v1/prefs', member, {ui: {huge: 'x'.repeat(5000), small: 's'}})
  const ui = (await big.json()).ui
  assert.equal(ui.huge, undefined)
  assert.equal(ui.small, 's')
})
