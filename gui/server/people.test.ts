import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync, readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import {Accounts} from './accounts.js'
import {Sessions} from './sessions.js'
import {createServer, type HostLike} from './http.js'
import {Primary} from './primary.js'

const imports: {file: string; text: string; mode: number}[] = []
const forgotten: string[] = []
const host: HostLike = {
  async handle() {
    return {ok: true}
  },
  async media() {
    return new Response('abc', {status: 200, headers: {'Content-Type': 'audio/mpeg'}})
  },
  async mediaName(kind, id) {
    return kind === 'job' && id === 'j1' ? "Don't Stop (live) é.mp3" : undefined
  },
  async forgetPerson(personId) {
    forgotten.push(personId)
  },
  async importCookiesFile(file) {
    imports.push({file, text: readFileSync(file, 'utf8'), mode: statSync(file).mode & 0o777})
    return {jobs: []}
  },
}

let dir: string
let app: ReturnType<typeof createServer>
let base: string
let owner = ''
let member = ''
let memberId = ''
let ownerId = ''

const call = (method: string, url: string, cookie: string, body?: unknown, extra: Record<string, string> = {}) =>
  fetch(base + url, {
    method,
    headers: {Origin: base, cookie, ...(body !== undefined ? {'Content-Type': 'application/json'} : {}), ...extra},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
const signin = async (name: string, password: string) => cookieOf(await call('POST', '/api/v1/signin', '', {name, password}))

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-people-'))
  const web = path.join(dir, 'web')
  mkdirSync(web)
  writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  const accounts = new Accounts({dir})
  app = createServer({host, accounts, sessions: new Sessions({dir}), webRoot: web, dataDir: dir, version: '1', setupCode: 'abc12345', primary: new Primary(dir)})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
  const setup = await fetch(base + '/api/v1/setup', {method: 'POST', headers: {Origin: base, 'Content-Type': 'application/json'}, body: JSON.stringify({name: 'Boss', password: 'boss-password-1', code: 'abc12345'})})
  owner = cookieOf(setup)
  ownerId = (await setup.json()).person.id
})
after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

test('owner adds, lists, edits a person; a person is refused', async () => {
  const made = await call('POST', '/api/v1/people', owner, {name: 'Sam', password: 'sam-password-1', role: 'person', permissions: {download: true, delete: false}})
  assert.equal(made.status, 201)
  const person = (await made.json()).person
  memberId = person.id
  assert.equal(person.role, 'person')
  assert.equal('passwordHash' in person, false)
  member = await signin('Sam', 'sam-password-1')
  assert.equal((await (await call('GET', '/api/v1/people', owner)).json()).people.length, 2)
  const patched = await call('PATCH', `/api/v1/people/${memberId}`, owner, {name: 'Samir', permissions: {addFiles: true}})
  assert.equal((await patched.json()).person.permissions.addFiles, true)
  for (const [m, u, b] of [['GET', '/api/v1/people', undefined], ['POST', '/api/v1/people', {name: 'X', password: 'xxxxxxxxxx'}], ['PATCH', `/api/v1/people/${ownerId}`, {name: 'Y'}], ['DELETE', `/api/v1/people/${ownerId}`, undefined], ['POST', `/api/v1/people/${ownerId}/password`, {password: 'zzzzzzzzzzz'}], ['POST', '/api/v1/cookies', 'x']] as const) {
    const res = await call(m, u, member, b, typeof b === 'string' ? {'Content-Type': 'text/plain'} : {})
    assert.equal(res.status, 403, `${m} ${u}`)
    assert.equal((await res.json()).error, 'You do not have permission for this.')
  }
  assert.equal((await call('PATCH', '/api/v1/people/nobody', owner, {name: 'Q'})).status, 404)
})

test('the last owner cannot be removed', async () => {
  const res = await call('DELETE', `/api/v1/people/${ownerId}`, owner)
  assert.equal(res.status, 400)
  assert.match((await res.json()).error, /first owner/)
})

test('password change checks the current one and signs out other sessions', async () => {
  const other = await signin('Samir', 'sam-password-1')
  const wrong = await call('POST', '/api/v1/me/password', member, {current: 'nope-nope-nope', password: 'brand-new-pass-1'})
  assert.equal(wrong.status, 400)
  assert.equal((await wrong.json()).error, 'The current password is not right.')
  assert.equal((await call('POST', '/api/v1/me/password', member, {current: 'sam-password-1', password: 'brand-new-pass-1'})).status, 204)
  assert.equal((await call('GET', '/api/v1/me', member)).status, 200)
  assert.equal((await call('GET', '/api/v1/me', other)).status, 401)
  assert.ok(await signin('Samir', 'brand-new-pass-1'))
})

test('sessions: list, owner sees all, revoke own, cannot revoke another person’s', async () => {
  const mine = (await (await call('GET', '/api/v1/sessions', member)).json()).sessions
  assert.ok(mine.length >= 1)
  assert.equal(mine.filter((s: {current: boolean}) => s.current).length, 1)
  assert.ok('lastUsed' in mine[0] && 'address' in mine[0] && 'label' in mine[0])
  assert.equal((await (await call('GET', '/api/v1/sessions?all=1', member)).json()).sessions.every((s: {personId?: string}) => s.personId === undefined), true)
  const all = (await (await call('GET', '/api/v1/sessions?all=1', owner)).json()).sessions
  assert.ok(all.some((s: {personId: string}) => s.personId === memberId))
  const ownerSession = all.find((s: {personId: string}) => s.personId === ownerId).id
  assert.equal((await call('DELETE', `/api/v1/sessions/${ownerSession}`, member)).status, 404)
  const memberSession = all.find((s: {id: string; personId: string}) => s.personId === memberId && s.id !== mine.find((m: {current: boolean}) => m.current).id).id
  assert.equal((await call('DELETE', `/api/v1/sessions/${memberSession}`, owner)).status, 204)
  const current = mine.find((s: {current: boolean}) => s.current).id
  const res = await call('DELETE', `/api/v1/sessions/${current}`, member)
  assert.equal(res.status, 204)
  assert.match(res.headers.get('set-cookie') ?? '', /Max-Age=0/)
  assert.equal((await call('GET', '/api/v1/me', member)).status, 401)
})

test('owner resets a password, which signs that person out', async () => {
  const s = await signin('Samir', 'brand-new-pass-1')
  assert.equal((await call('POST', `/api/v1/people/${memberId}/password`, owner, {password: 'reset-by-owner-1'})).status, 204)
  assert.equal((await call('GET', '/api/v1/me', s)).status, 401)
  assert.ok(await signin('Samir', 'reset-by-owner-1'))
})

test('cookies upload reaches the host through a private temp file that is removed', async () => {
  const text = '# Netscape HTTP Cookie File\n.example.com\tTRUE\t/\tTRUE\t0\tid\tvalue\n'
  const res = await call('POST', '/api/v1/cookies', owner, text, {'Content-Type': 'text/plain'})
  assert.equal(res.status, 200)
  assert.deepEqual((await res.json()).result, {jobs: []})
  assert.equal(imports.length, 1)
  assert.equal(imports[0].text, text)
  assert.ok(imports[0].file.startsWith(path.join(dir, 'tmp')))
  if (process.platform !== 'win32') assert.equal(imports[0].mode, 0o600)
  assert.equal(existsSync(imports[0].file), false)
  assert.equal((await call('POST', '/api/v1/cookies', owner, text, {'Content-Type': 'application/json'})).status, 415)
  assert.equal((await call('POST', '/api/v1/cookies', owner, 'x'.repeat(1024 * 1024 + 1), {'Content-Type': 'text/plain'})).status, 413)
  const refused = await call('POST', '/api/v1/request', owner, {request: {op: 'importCookies', path: '/etc/passwd'}})
  assert.equal(refused.status, 400)
  assert.equal(imports.length, 1)
})

test('the people list marks the first owner as primary', async () => {
  const {people} = await (await call('GET', '/api/v1/people', owner)).json()
  assert.deepEqual(people.filter((p: {primary?: boolean}) => p.primary).map((p: {id: string}) => p.id), [ownerId])
})

test('person removal revokes sessions; download adds a disposition', async () => {
  const dl = await call('GET', '/media/v1/job/j1?download=1', owner)
  assert.equal(dl.headers.get('content-disposition'), "attachment; filename*=UTF-8''Don%27t%20Stop%20%28live%29%20%C3%A9.mp3")
  assert.equal(await dl.text(), 'abc')
  assert.equal((await call('GET', '/media/v1/job/j1', owner)).headers.get('content-disposition'), null)
  assert.equal((await call('GET', '/media/v1/job/zz?download=1', owner)).headers.get('content-disposition'), null)
  const s = await signin('Samir', 'reset-by-owner-1')
  assert.equal((await call('DELETE', `/api/v1/people/${memberId}`, owner)).status, 204)
  assert.deepEqual(forgotten, [memberId])
  assert.equal((await call('GET', '/api/v1/me', s)).status, 401)
  assert.equal((await call('POST', '/api/v1/people', owner, {name: 'A', password: 'short'})).status, 400)
})
