import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {AddressInfo} from 'node:net'
import type {Job, PushEvent, Snapshot} from '../../packages/shared/contracts.js'
import {Accounts} from './accounts.js'
import {Sessions} from './sessions.js'
import {createServer, type HostLike} from './http.js'
import {ActivityLog} from './activity-log.js'
import {createLogger} from './log.js'

const lines: string[] = []
const sink = (line: string) => lines.push(line)
const logger = createLogger({level: 'debug', out: sink, err: sink})
const host: HostLike = {
  async handle() {
    return {ok: true}
  },
  async mediaName() {
    return undefined
  },
  async importCookiesFile() {
    return {}
  },
  async media() {
    return new Response('x')
  },
}

let dir: string
let app: ReturnType<typeof createServer>
let base: string

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'keepfin-log-'))
  const web = path.join(dir, 'web')
  mkdirSync(web, {recursive: true})
  writeFileSync(path.join(web, 'index.html'), '<html><head></head></html>')
  app = createServer({host, accounts: new Accounts({dir}), sessions: new Sessions({dir}), webRoot: web, dataDir: dir, version: '1.0.0', setupCode: 'abc12345', logger})
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
})

after(async () => {
  await app.close()
  rmSync(dir, {recursive: true, force: true})
})

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + url, {method: 'POST', headers: {'Content-Type': 'application/json', Origin: base, ...headers}, body: JSON.stringify(body)})
const has = (pattern: RegExp) => lines.some((line) => pattern.test(line))

test('setup, a failed sign-in, a sign-in and a request leave lines, and no secrets', async () => {
  const setup = await post('/api/v1/setup', {name: 'Owner', password: 'correct horse battery', code: 'abc12345'})
  const cookie = (setup.headers.get('set-cookie') ?? '').split(';')[0]
  await post('/api/v1/signin', {name: 'Owner', password: 'wrong password'})
  await post('/api/v1/signin', {name: 'Owner', password: 'correct horse battery'})
  await post('/api/v1/request', {request: {op: 'inspect', url: 'https://video.example/watch?v=1&access_token=SECRETTOKEN'}}, {Cookie: cookie})
  await post('/api/v1/signout', {}, {Cookie: cookie})
  await new Promise((resolve) => setTimeout(resolve, 50))

  assert.ok(has(/INFO {2}people: setup done: owner "Owner" created from 127\.0\.0\.1/))
  assert.ok(has(/INFO {2}auth: sign-in failed for "Owner" from 127\.0\.0\.1/))
  assert.ok(has(/INFO {2}auth: sign-in ok: "Owner" from 127\.0\.0\.1/))
  assert.ok(has(/INFO {2}download: preview asked for https:\/\/video\.example\/watch by Owner/))
  assert.ok(has(/INFO {2}auth: sign-out: "Owner"/))
  assert.ok(has(/DEBUG server: POST \/api\/v1\/signin 401/))
  const all = lines.join('\n')
  for (const secret of ['correct horse battery', 'wrong password', 'abc12345', 'SECRETTOKEN', cookie.split('=')[1]]) assert.equal(all.includes(secret), false, `${secret} leaked`)
})

test('repeated failures say how long the block lasts and later tries are throttled', async () => {
  for (let i = 0; i < 6; i++) await post('/api/v1/signin', {name: 'Ann', password: 'nope nope nope'})
  assert.ok(has(/sign-in failed for "Ann".*blocked for \d+ min/))
  assert.ok(has(/WARN {2}auth: sign-in throttled for "Ann"/))
})

const job = (patch: Partial<Job>): Job =>
  ({id: 'j1', url: 'https://video.example/v?x=1', title: 'A video', provider: 'Example', status: 'queued', percent: 0, createdAt: 1, ...patch}) as Job
const snapshot = (jobs: Job[]): PushEvent => ({type: 'snapshot', snapshot: {jobs, engine: {tools: [], busy: false}} as unknown as Snapshot})

test('a job logs its changes once: queued, finished with size and place, failed with the plain reason', () => {
  const out: string[] = []
  const activity = new ActivityLog(createLogger({out: (line) => out.push(line), err: (line) => out.push(line)}), (owner) => (owner === 'p2' ? 'Sam' : 'Owner'))
  activity.observe(snapshot([]))
  activity.observe(snapshot([job({})]))
  activity.observe(snapshot([job({status: 'downloading', percent: 40})]))
  activity.observe(snapshot([job({status: 'completed', fileSize: 5 * 1024 * 1024, file: '/media/Videos/Example/a.mp4'})]))
  activity.observe(snapshot([job({status: 'completed', fileSize: 5 * 1024 * 1024, file: '/media/Videos/Example/a.mp4'})]))
  activity.observe(snapshot([job({id: 'j2', owner: 'p2', title: 'Broken', status: 'queued'})]))
  activity.observe(snapshot([job({id: 'j2', owner: 'p2', title: 'Broken', status: 'failed', error: 'This video is private.'})]))
  assert.equal(out.length, 4)
  assert.match(out[0], /INFO {2}download: queued "A video" \(Example\) for Owner/)
  assert.match(out[1], /finished "A video" \(Example, 5\.0 MB\), saved in "Example" for Owner/)
  assert.match(out[3], /failed "Broken" for Sam: This video is private\./)
  assert.equal(out.join('').includes('x=1'), false)
})

test('jobs already queued at start are not announced, and a collection and a scan are counted', () => {
  const out: string[] = []
  const activity = new ActivityLog(createLogger({out: (line) => out.push(line), err: (line) => out.push(line)}), () => 'Owner')
  activity.seed([job({status: 'completed'})])
  activity.observe(snapshot([job({status: 'completed'})]))
  activity.observe({type: 'discovery', discovery: {id: 'd', title: 'Mix', entries: [{}, {}, {}], state: 'completed'}} as unknown as PushEvent)
  activity.observe({type: 'library', library: {scanning: true, items: []}} as unknown as PushEvent)
  activity.observe({type: 'library', library: {scanning: false, items: [{}, {}], problems: []}} as unknown as PushEvent)
  assert.equal(out.length, 2)
  assert.match(out[0], /collection found: "Mix" with 3 items/)
  assert.match(out[1], /scan finished: 2 items, 0 problems/)
})
