import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {WebSocket} from 'ws'
import {Accounts} from './accounts.js'
import {Sessions} from './sessions.js'
import {createServer, type HostLike} from './http.js'

const calls: {request: unknown; caller: unknown}[] = []
const mediaUrls: string[] = []
const host: HostLike = {
  async handle(request, caller) {
    calls.push({request, caller})
    if (request.op === 'boom') throw new Error('It broke.')
    return {ok: true}
  },
  async mediaName() {
    return undefined
  },
  async importCookiesFile() {
    return {}
  },
  async media(request) {
    mediaUrls.push(request.url)
    return new Response('abc', {status: 206, headers: {'Content-Range': 'bytes 0-2/10', 'Content-Type': 'audio/mpeg'}})
  },
}

let dir: string
let app: ReturnType<typeof createServer>
let accounts: Accounts
let base: string
let origin: string

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-http-'))
  const web = path.join(dir, 'web')
  mkdirSync(path.join(web, 'assets'), {recursive: true})
  writeFileSync(path.join(dir, 'secret.txt'), 'secret')
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="x"></head><body>app</body></html>')
  writeFileSync(path.join(web, 'assets', 'a.js'), 'console.log(1)')
  accounts = new Accounts({dir})
  app = createServer({host, accounts, sessions: new Sessions({dir}), webRoot: web, dataDir: dir, version: '9.9.9', setupCode: 'abc12345'})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const {port} = app.server.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
  origin = base
})

after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + url, {
    method: 'POST',
    redirect: 'manual',
    headers: {'Content-Type': 'application/json', Origin: origin, ...headers},
    body: JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]

let ownerCookie = ''
let personCookie = ''

test('hello and healthz need no sign-in; setup is open at first', async () => {
  const hello = await (await fetch(base + '/api/v1/hello')).json()
  assert.deepEqual(hello, {product: 'Keepfin Server', version: '9.9.9', api: 1, setup: true})
  assert.equal(await (await fetch(base + '/healthz')).text(), 'ok')
  assert.equal((await fetch(base + '/setup')).status, 200)
  assert.equal((await fetch(base + '/', {redirect: 'manual'})).headers.get('location'), '/setup')
})

test('setup creates the owner and signs in, once', async () => {
  const short = await post('/api/v1/setup', {name: 'Owner', password: 'short', code: 'abc12345'})
  assert.equal(short.status, 400)
  const res = await post('/api/v1/setup', {name: 'Owner', password: 'correct horse battery', code: 'abc12345'})
  assert.equal(res.status, 200)
  assert.equal((await res.json()).person.role, 'owner')
  ownerCookie = cookieOf(res)
  assert.match(res.headers.get('set-cookie') ?? '', /HttpOnly/)
  assert.equal((await post('/api/v1/setup', {name: 'X', password: 'another long one', code: 'abc12345'})).status, 409)
  assert.equal((await fetch(base + '/setup', {redirect: 'manual'})).status, 303)
  const me = await fetch(base + '/api/v1/me', {headers: {Cookie: ownerCookie}})
  assert.equal((await me.json()).person.name, 'Owner')
})

test('sign-in works, fails, and is throttled', async () => {
  const owner = accounts.list()[0]
  const person = await accounts.add(owner.id, {name: 'Sam', password: 'sams long password'})
  const ok = await post('/api/v1/signin', {name: 'sam', password: 'sams long password'})
  assert.equal(ok.status, 200)
  personCookie = cookieOf(ok)
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/v1/signin', {name: 'Ann', password: 'wrong wrong wrong'})).status, 401)
  const blocked = await post('/api/v1/signin', {name: 'Ann', password: 'wrong wrong wrong'})
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  assert.ok(person.id)
})

test('requests need a session and permission, and reach the host with the caller', async () => {
  const anon = await post('/api/v1/request', {request: {op: 'state'}})
  assert.equal(anon.status, 401)
  const denied = await post('/api/v1/request', {request: {op: 'updateSettings'}}, {Cookie: personCookie})
  assert.equal(denied.status, 403)
  assert.deepEqual(await denied.json(), {error: 'You do not have permission for this.'})
  const res = await post('/api/v1/request', {request: {op: 'state'}}, {Cookie: ownerCookie})
  assert.deepEqual(await res.json(), {result: {ok: true}})
  const last = calls[calls.length - 1] as {caller: {role: string; personId: string}}
  assert.equal(last.caller.role, 'owner')
  const scale = await post('/api/v1/request', {request: {op: 'windowScale'}}, {Cookie: ownerCookie})
  assert.deepEqual(await scale.json(), {result: null})
  assert.equal(calls.some((c) => (c.request as {op: string}).op === 'windowScale'), false)
  const bad = await post('/api/v1/request', {request: {op: 'boom'}}, {Cookie: ownerCookie})
  assert.equal(bad.status, 400)
  assert.deepEqual(await bad.json(), {error: 'It broke.'})
})

test('a wrong or missing Origin is refused', async () => {
  const wrong = await post('/api/v1/request', {request: {op: 'state'}}, {Cookie: ownerCookie, Origin: 'http://evil.example'})
  assert.equal(wrong.status, 403)
  const none = await fetch(base + '/api/v1/request', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Cookie: ownerCookie},
    body: '{"request":{"op":"state"}}',
  })
  assert.equal(none.status, 403)
})

test('media maps to keepfin-media and streams the 206', async () => {
  assert.equal((await fetch(base + '/media/v1/item/abc')).status, 401)
  const res = await fetch(base + '/media/v1/sub/abc/2', {headers: {Cookie: ownerCookie, Range: 'bytes=0-2'}})
  assert.equal(res.status, 206)
  assert.equal(res.headers.get('content-range'), 'bytes 0-2/10')
  assert.equal(await res.text(), 'abc')
  assert.equal(mediaUrls[mediaUrls.length - 1], 'keepfin-media://sub/abc/2')
})

test('static files: signed in gets the page, traversal is blocked, security headers are set', async () => {
  const anon = await fetch(base + '/', {redirect: 'manual'})
  assert.equal(anon.headers.get('location'), '/signin')
  const page = await fetch(base + '/', {headers: {Cookie: ownerCookie}})
  const html = await page.text()
  assert.match(html, /keepfin-server/)
  assert.doesNotMatch(html, /http-equiv/)
  assert.equal(page.headers.get('cache-control'), 'no-cache')
  assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'self'/)
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(page.headers.get('access-control-allow-origin'), null)
  const asset = await fetch(base + '/assets/a.js')
  assert.match(asset.headers.get('cache-control') ?? '', /immutable/)
  assert.match(asset.headers.get('content-type') ?? '', /javascript/)
  for (const url of ['/assets/..%2f..%2fsecret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt']) {
    const res = await fetch(base + url, {headers: {Cookie: ownerCookie}})
    assert.notEqual(await res.text(), 'secret')
  }
  assert.equal((await fetch(base + '/missing.js')).status, 404)
})

test('the events socket receives pushes after sign-in only', async () => {
  const wsUrl = base.replace('http', 'ws') + '/api/v1/events'
  await new Promise<void>((resolve) => {
    const ws = new WebSocket(wsUrl, {headers: {Origin: origin}})
    ws.on('unexpected-response', (_req, res) => {
      assert.equal(res.statusCode, 401)
      resolve()
    })
    ws.on('error', () => {})
  })
  const ws = new WebSocket(wsUrl, {headers: {Origin: origin, Cookie: ownerCookie}})
  await new Promise((resolve, reject) => {
    ws.on('open', resolve)
    ws.on('error', reject)
  })
  const message = new Promise<string>((resolve) => ws.on('message', (data) => resolve(String(data))))
  app.push({type: 'hello', n: 1})
  assert.deepEqual(JSON.parse(await message), {type: 'hello', n: 1})
  ws.close()
})
