import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {Accounts} from './accounts.js'
import {Sessions} from './sessions.js'
import {createServer, type HostLike} from './http.js'
import {authScript, setupPage, signinPage} from './pages.js'

const host: HostLike = {
  async handle() {
    return {}
  },
  async mediaName() {
    return undefined
  },
  async importCookiesFile() {
    return {}
  },
  async media() {
    return new Response('', {status: 204})
  },
}

let dir: string
let app: ReturnType<typeof createServer>
let base: string
let ownerId = ''
let memberId = ''
let ownerCookie = ''
let memberCookie = ''

const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const post = (url: string, body: unknown, cookie = '') =>
  fetch(base + url, {method: 'POST', redirect: 'manual', headers: {'Content-Type': 'application/json', Origin: base, ...(cookie ? {Cookie: cookie} : {})}, body: JSON.stringify(body)})
const call = (method: string, url: string, cookie: string, body?: Buffer | string, type?: string, origin = base) =>
  fetch(base + url, {method, redirect: 'manual', headers: {Origin: origin, Cookie: cookie, ...(type ? {'Content-Type': type} : {})}, body: body as never})
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-photos-'))
  const web = path.join(dir, 'web')
  mkdirSync(web, {recursive: true})
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><html><head></head><body>app</body></html>')
  const data = path.join(dir, 'config', 'server')
  mkdirSync(data, {recursive: true})
  const accounts = new Accounts({dir: data})
  const owner = await accounts.createOwner('Owner', 'owner-password-1')
  ownerId = owner.id
  const member = await accounts.add(owner.id, {name: 'Member', password: 'member-password-1', role: 'person'})
  memberId = member.id
  app = createServer({host, accounts, sessions: new Sessions({dir: data}), webRoot: web, dataDir: data, mediaRoot: path.join(dir, 'media'), version: '1.0.0'})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  const o = await post('/api/v1/signin', {name: 'Owner', password: 'owner-password-1'})
  ownerCookie = cookieOf(o)
  memberCookie = cookieOf(await post('/api/v1/signin', {name: 'Member', password: 'member-password-1'}))
  assert.ok(ownerCookie && memberCookie)
})

after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

test('a photo is stored, read by anyone signed in, replaced and removed', async () => {
  const me0 = (await (await call('GET', '/api/v1/me', memberCookie)).json()) as {person: {photo?: number}}
  assert.equal(me0.person.photo, undefined)
  assert.equal((await call('GET', `/api/v1/people/${memberId}/photo`, ownerCookie)).status, 404)

  assert.equal((await call('PUT', '/api/v1/me/photo', memberCookie, png, 'image/png')).status, 204)
  const me1 = (await (await call('GET', '/api/v1/me', memberCookie)).json()) as {person: {photo?: number}}
  assert.equal(typeof me1.person.photo, 'number')

  const read = await call('GET', `/api/v1/people/${memberId}/photo`, ownerCookie)
  assert.equal(read.status, 200)
  assert.equal(read.headers.get('content-type'), 'image/png')
  assert.equal(read.headers.get('cache-control'), 'no-cache')
  const etag = read.headers.get('etag')!
  assert.ok(etag)
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), png)
  const again = await fetch(`${base}/api/v1/people/${memberId}/photo`, {headers: {Cookie: ownerCookie, 'If-None-Match': etag}})
  assert.equal(again.status, 304)

  const people = (await (await call('GET', '/api/v1/people', ownerCookie)).json()) as {people: {id: string; photo?: number}[]}
  assert.equal(people.people.find((p) => p.id === memberId)?.photo, me1.person.photo)
  assert.equal(people.people.find((p) => p.id === ownerId)?.photo, undefined)

  const jpeg = Buffer.from('ffd8ffe000104a464946', 'hex')
  assert.equal((await call('PUT', '/api/v1/me/photo', memberCookie, jpeg, 'image/jpeg')).status, 204)
  const replaced = await call('GET', `/api/v1/people/${memberId}/photo`, memberCookie)
  assert.equal(replaced.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await replaced.arrayBuffer()), jpeg)
  assert.equal(existsSync(path.join(dir, 'config', 'server', 'photos', `${memberId}.png`)), false)

  assert.equal((await call('DELETE', '/api/v1/me/photo', memberCookie)).status, 204)
  assert.equal((await call('GET', `/api/v1/people/${memberId}/photo`, ownerCookie)).status, 404)
})

test('photos refuse the wrong type, a big file, a stranger and a foreign page', async () => {
  assert.equal((await call('PUT', '/api/v1/me/photo', memberCookie, 'hello', 'text/plain')).status, 415)
  assert.equal((await call('PUT', '/api/v1/me/photo', memberCookie, Buffer.alloc(512 * 1024 + 1), 'image/webp')).status, 413)
  assert.equal((await call('PUT', '/api/v1/me/photo', memberCookie, png, 'image/png', 'http://evil.example')).status, 403)
  assert.equal((await fetch(`${base}/api/v1/people/${memberId}/photo`)).status, 401)
  assert.equal((await call('PUT', '/api/v1/me/photo', '', png, 'image/png')).status, 401)
  assert.equal((await call('GET', '/api/v1/people/nobody/photo', ownerCookie)).status, 404)
  assert.equal((await call('GET', '/api/v1/people/..%2Fx/photo', ownerCookie)).status, 404)
})

test('removing a person removes their photo', async () => {
  const added = await post('/api/v1/people', {name: 'Temp', password: 'temp-password-1', role: 'person'}, ownerCookie)
  const id = ((await added.json()) as {person: {id: string}}).person.id
  const tempCookie = cookieOf(await post('/api/v1/signin', {name: 'Temp', password: 'temp-password-1'}))
  assert.equal((await call('PUT', '/api/v1/me/photo', tempCookie, png, 'image/png')).status, 204)
  const file = path.join(dir, 'config', 'server', 'photos', `${id}.png`)
  assert.equal(existsSync(file), true)
  assert.equal((await call('DELETE', `/api/v1/people/${id}`, ownerCookie)).status, 204)
  assert.equal(existsSync(file), false)
})

test('remember: false gives a session cookie; true or absent keeps Max-Age', async () => {
  const session = await post('/api/v1/signin', {name: 'Member', password: 'member-password-1', remember: false})
  assert.equal(session.status, 200)
  assert.doesNotMatch(session.headers.get('set-cookie')!, /Max-Age/)
  const kept = await post('/api/v1/signin', {name: 'Member', password: 'member-password-1', remember: true})
  assert.match(kept.headers.get('set-cookie')!, /Max-Age=2592000/)
  const absent = await post('/api/v1/signin', {name: 'Member', password: 'member-password-1'})
  assert.match(absent.headers.get('set-cookie')!, /Max-Age=2592000/)
})

test('server storage is for owners and has the guide shape', async () => {
  assert.equal((await call('GET', '/api/v1/server/storage', memberCookie)).status, 403)
  const res = await call('GET', '/api/v1/server/storage', ownerCookie)
  assert.equal(res.status, 200)
  const body = (await res.json()) as {media: {inside: string; where: string; saved: boolean}; config: {inside: string; where: string; saved: boolean}; freeBytes?: number}
  assert.equal(body.media.inside, path.join(dir, 'media'))
  assert.equal(body.config.inside, path.join(dir, 'config'))
  for (const part of [body.media, body.config]) {
    assert.equal(typeof part.where, 'string')
    assert.equal(typeof part.saved, 'boolean')
  }
})

test('the pages: keep me signed in, recent people, switch person, setup lands on /welcome', () => {
  const html = signinPage()
  assert.match(html, /id="remember"[^>]*checked/)
  assert.match(html, /Keep me signed in/)
  assert.match(html, /id="recent"/)
  assert.match(setupPage(), /run docker compose logs/)
  assert.match(authScript, /keepfin-recent-people/)
  assert.match(authScript, /Switch person/)
  assert.match(authScript, /Choose who is signing in, or type a name\./)
  assert.match(authScript, /location\.href=setup\?'\/welcome':target\(\)/)
  assert.match(authScript, /PasswordCredential/)
  assert.doesNotMatch(html, /<script(?![^>]*src=)[^>]*>\s*\S/)
})

test('/welcome serves the page when signed in and sends others to sign in', async () => {
  const signedIn = await fetch(base + '/welcome', {headers: {Cookie: ownerCookie}})
  assert.equal(signedIn.status, 200)
  assert.match(await signedIn.text(), /app/)
  assert.equal((await fetch(base + '/welcome', {redirect: 'manual'})).headers.get('location'), '/signin')
})
