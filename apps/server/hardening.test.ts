import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {WebSocket} from 'ws'
import {Accounts} from './accounts.js'
import {Sessions} from './sessions.js'
import {Throttle} from './throttle.js'
import {Limiter} from './limiter.js'
import {makeSetupCode, setupCodeFor} from './setup-code.js'
import {createServer, type HostLike} from './http.js'

const calls: {op: string}[] = []
const host: HostLike = {
  async handle(request) {
    calls.push(request)
    return {ok: true}
  },
  async mediaName() {
    return undefined
  },
  async importCookiesFile() {
    return {}
  },
  async media() {
    return new Response('abc', {status: 200, headers: {'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Type': 'audio/mpeg'}})
  },
}

let dir: string
let media: string
let app: ReturnType<typeof createServer>
let base: string
let cookie = ''
let addressSeen = ''

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + url, {method: 'POST', redirect: 'manual', headers: {'Content-Type': 'application/json', Origin: base, ...headers}, body: JSON.stringify(body)})
const request = (req: Record<string, unknown>) => post('/api/v1/request', {request: req}, {Cookie: cookie})

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-hard-'))
  media = path.join(dir, 'media')
  mkdirSync(path.join(media, 'Music'), {recursive: true})
  mkdirSync(path.join(dir, 'outside'))
  try {
    symlinkSync(path.join(dir, 'outside'), path.join(media, 'link'), 'junction')
  } catch {}
  const web = path.join(dir, 'web')
  mkdirSync(web)
  writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  app = createServer({
    host,
    accounts: new Accounts({dir}),
    sessions: new Sessions({dir}),
    throttle: new Throttle(),
    webRoot: web,
    dataDir: dir,
    version: '1',
    mediaRoot: media,
    setupCode: 'right1234',
    trustProxy: ['127.0.0.1'],
  })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
})

after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

test('setup needs the code, compares it exactly and is throttled', async () => {
  const body = {name: 'Owner', password: 'long enough password'}
  const none = await post('/api/v1/setup', body, {'X-Forwarded-For': '203.0.113.9'})
  assert.equal(none.status, 403)
  assert.deepEqual(await none.json(), {error: 'The setup code is not right.'})
  assert.equal((await post('/api/v1/setup', {...body, code: 'wrong'}, {'X-Forwarded-For': '203.0.113.9'})).status, 403)
  for (let i = 0; i < 3; i++) await post('/api/v1/setup', {...body, code: 'nope'}, {'X-Forwarded-For': '203.0.113.9'})
  assert.equal((await post('/api/v1/setup', {...body, code: 'right1234'}, {'X-Forwarded-For': '203.0.113.9'})).status, 429)
  const ok = await post('/api/v1/setup', {...body, code: 'right1234'}, {'X-Forwarded-For': '203.0.113.10'})
  assert.equal(ok.status, 200)
  cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0]
})

test('the setup code is 8 look-alike-free characters, or the one from the environment', () => {
  assert.match(makeSetupCode(), /^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/)
  assert.equal(setupCodeFor(true, {KEEPFIN_SETUP_CODE: 'mine'}), 'mine')
  assert.equal(setupCodeFor(false, {}), undefined)
})

test('a browser cannot send paths', async () => {
  for (const op of ['libraryImport', 'libraryAddFrom', 'importCookies']) {
    for (const field of op === 'libraryImport' || op === 'libraryAddFrom' ? ['paths', 'path'] : ['path']) {
      const res = await request({op, [field]: ['/etc/passwd']})
      assert.equal(res.status, 400, `${op} ${field}`)
      assert.deepEqual(await res.json(), {error: 'The request is not valid.'})
    }
  }
  assert.equal(calls.length, 0)
})

test('spaces must live inside the media folder', async () => {
  const message = {error: 'Spaces on the server live inside the media folder.'}
  for (const folder of [path.join(dir, 'elsewhere'), path.join(media, '..', 'x'), 'relative', path.join(media, 'link', 'escape')]) {
    const res = await request({op: 'spaceSave', spaceDef: {id: 's', folder}})
    assert.equal(res.status, 400, folder)
    assert.deepEqual(await res.json(), message)
  }
  assert.equal((await request({op: 'updateSettings', settings: {outDir: path.join(dir, 'elsewhere')}})).status, 400)
  assert.equal((await request({op: 'spaceSave', spaceDef: {id: 's', folder: path.join(media, 'Music', 'new')}})).status, 200)
  assert.equal((await request({op: 'spaceReorder', ids: ['a', 'b']})).status, 200)
})

test('a cover must be an inline image', async () => {
  for (const cover of ['/etc/passwd', 'C:\\x.png', 'https://example.com/a.jpg', 'data:text/html;base64,AAAA']) {
    assert.equal((await request({op: 'libraryEditInfo', id: 'x', info: {cover}})).status, 400, cover)
  }
  assert.equal((await request({op: 'libraryEditInfo', id: 'x', info: {cover: 'data:image/png;base64,AAAA', title: 't'}})).status, 200)
  assert.equal((await request({op: 'libraryEditInfo', id: 'x', info: {title: 't'}})).status, 200)
})

test('media answers carry no cross-origin allowances', async () => {
  const res = await fetch(base + '/media/v1/item/abc', {headers: {Cookie: cookie}})
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  assert.equal(res.headers.get('cross-origin-resource-policy'), null)
})

test('the events socket takes tiny messages and at most 8 per session', async () => {
  const open = () =>
    new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(base.replace('http', 'ws') + '/api/v1/events', {headers: {Cookie: cookie, Origin: base}})
      ws.on('open', () => resolve(ws))
      ws.on('error', reject)
    })
  const first = await open()
  const closed = new Promise<number>((resolve) => first.on('close', (code) => resolve(code)))
  const others: WebSocket[] = []
  for (let i = 0; i < 8; i++) others.push(await open())
  assert.equal(await closed, 1008)
  const big = others[7]
  const bigClosed = new Promise<number>((resolve) => big.on('close', (code) => resolve(code)))
  big.send('x'.repeat(2000))
  assert.equal(await bigClosed, 1009)
  for (const ws of others) ws.terminate()
})

test('sign-in counts attempts before the slow check, so a burst cannot pass the cap', async () => {
  let verified = 0
  const burst = await Promise.all(
    Array.from({length: 20}, () => post('/api/v1/signin', {name: 'Owner', password: 'wrong wrong wrong'}, {'X-Forwarded-For': '198.51.100.7'})),
  )
  verified = burst.filter((res) => res.status === 401).length
  assert.ok(verified <= 5, `${verified} attempts got through`)
  assert.ok(burst.some((res) => res.status === 429))
})

test('one address failing does not lock the owner out from another', async () => {
  const stranger = '198.51.100.8'
  for (let i = 0; i < 6; i++) await post('/api/v1/signin', {name: 'Owner', password: 'wrong wrong wrong'}, {'X-Forwarded-For': stranger})
  assert.equal((await post('/api/v1/signin', {name: 'Owner', password: 'long enough password'}, {'X-Forwarded-For': '198.51.100.9'})).status, 200)
})

test('behind a proxy the right-most address that is not a proxy is the client', async () => {
  // a client cannot pick its own address by sending a forged first entry
  for (let i = 0; i < 6; i++) await post('/api/v1/signin', {name: 'Zed', password: 'wrong wrong wrong'}, {'X-Forwarded-For': `10.${i}.0.1, 198.51.100.20`})
  const blocked = await post('/api/v1/signin', {name: 'Zed', password: 'wrong wrong wrong'}, {'X-Forwarded-For': '10.99.0.1, 198.51.100.20'})
  assert.equal(blocked.status, 429)
  addressSeen = 'checked'
  assert.ok(addressSeen)
})

test('the limiter runs 4 at a time, queues the rest and refuses past 32 waiting', async () => {
  const limiter = new Limiter(4, 32)
  let running = 0
  let peak = 0
  const release: (() => void)[] = []
  const work = () =>
    limiter.run(async () => {
      running++
      peak = Math.max(peak, running)
      await new Promise<void>((resolve) => release.push(resolve))
      running--
    })
  const jobs = Array.from({length: 36}, work)
  await new Promise((r) => setTimeout(r, 10))
  const refused = await work().then(() => false, (error: {status?: number}) => error.status === 503)
  assert.equal(refused, true)
  assert.equal(peak, 4)
  while (release.length || running) {
    release.shift()?.()
    await new Promise((r) => setTimeout(r, 1))
  }
  await Promise.all(jobs)
  assert.equal(peak, 4)
})
