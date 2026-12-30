// A kept shared space gets its files even when the server could not hand one over the first time.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Readable} from 'node:stream'
import {test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {ServerShared} from './serverShared.js'

const bytes = Buffer.from('a song')
const hex = createHash('sha256').update(bytes).digest('hex')
const item = {id: 'one', title: 'One', media: 'audio', content: `sha256:${hex}`, size: bytes.length, addedAt: 1, hasArt: false}
const answer = (status: number, body: Buffer | object = {}) => ({status, res: Object.assign(Readable.from([Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))]), {statusCode: status})})

function open(file: (asked: number) => ReturnType<typeof answer>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keepfin-shared-'))
  let asked = 0
  const request = async (_method: string, url: string) => {
    if (url === '/api/v1/sync/shared') return answer(200, {version: 'v1', spaces: [{id: 'music', name: 'Music', kind: 'music', ownerName: 'Alex', level: 'view', count: 1, bytes: bytes.length}]})
    if (url.includes('/items')) return answer(200, {items: [item]})
    return file(++asked)
  }
  const shared = new ServerShared({dir, client: {request} as never, libraryId: 'lib', reachable: () => true, changed: () => {}, retryMs: 20})
  return {shared, asked: () => asked, kept: path.join(dir, 'files', hex), done: async () => (await shared.clear(), fs.rmSync(dir, {recursive: true, force: true}))}
}
const soon = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await delay(20)
  return check()
}

for (const status of [404, 503])
  test(`a file the server answered ${status} for is asked for again soon`, async () => {
    const {shared, kept, done} = open((asked) => (asked < 3 ? answer(status) : answer(200, bytes)))
    await shared.refresh(new AbortController().signal)
    await shared.keep('music', true)
    assert.ok(await soon(() => fs.existsSync(kept)), 'the file came')
    await done()
  })

test('a file the server never hands over is not asked for endlessly, and nothing is asked after clear', async () => {
  const {shared, asked, done} = open(() => answer(404))
  await shared.refresh(new AbortController().signal)
  await shared.keep('music', true)
  await delay(1500)
  const tries = asked()
  assert.ok(tries > 2 && tries <= 7, `${tries} tries`)
  await delay(300)
  assert.equal(asked(), tries)
  await done()
})
