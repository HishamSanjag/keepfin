import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {DownloadRecord} from '../../shared/devices.js'
import {cleanRecord, HISTORY_BATCH, HistoryClient, HistoryStore, type LocalDownload} from './serverHistory.js'

/** A server that takes posts of at most HISTORY_BATCH records, as the real route does. */
function fakeServer() {
  const posts: DownloadRecord[][] = []
  const client = {
    async json<T>(method: string, route: string, init?: {json?: {records: DownloadRecord[]}}): Promise<T> {
      if (method === 'POST') {
        const records = init!.json!.records
        if (records.length > HISTORY_BATCH) throw new Error('The records are not valid.')
        posts.push(records)
        return {cursor: 1, added: records.length} as T
      }
      if (method === 'GET' && route.startsWith('/v1/history')) return {cursor: 1, records: []} as T
      return {} as T
    },
  }
  return {posts, client}
}

async function open(now: number) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-history-'))
  const server = fakeServer()
  const history = await HistoryClient.open({file: path.join(dir, 'history.json'), client: server.client as never, reachable: () => true, deviceName: 'Desk PC', changed: () => {}, now: () => now})
  return {history, server}
}

test('a long time offline is sent in batches the server accepts, and every record arrives once', async () => {
  const {history, server} = await open(1_000)
  const jobs: LocalDownload[] = Array.from({length: 450}, (_, i) => ({id: `j${i}`, url: `https://x/${i}`, title: `T${i}`, status: 'completed', kind: 'video', createdAt: 2_000, completedAt: 3_000 + i}))
  await history.note(jobs)
  assert.deepEqual(server.posts.map((p) => p.length), [200, 200, 50])
  assert.equal(new Set(server.posts.flat().map((r) => r.id)).size, 450)
  await history.note(jobs)
  assert.equal(server.posts.length, 3, 'nothing is sent twice')
})

test('failed and cancelled downloads join the history too, with their kind; ones from before history began do not', async () => {
  const {history, server} = await open(5_000)
  await history.note([
    {id: 'ok', url: 'https://x/ok', status: 'completed', kind: 'audio', createdAt: 6_000, completedAt: 7_000},
    {id: 'bad', url: 'https://x/bad', status: 'failed', error: 'Not available', kind: 'video', createdAt: 6_000, startedAt: 6_100},
    {id: 'stop', url: 'https://x/stop', status: 'cancelled', kind: 'gallery', createdAt: 6_000},
    {id: 'old', url: 'https://x/old', status: 'failed', createdAt: 1_000},
    {id: 'live', url: 'https://x/live', status: 'downloading', createdAt: 6_000},
  ])
  const sent = new Map(server.posts.flat().map((r) => [r.id, r]))
  assert.deepEqual([...sent.keys()].sort(), ['bad', 'ok', 'stop'])
  assert.equal(sent.get('ok')!.kind, 'audio')
  assert.equal(sent.get('bad')!.state, 'failed')
  assert.equal(sent.get('bad')!.finishedAt, 5_000, 'no finish time: the time it was noticed')
  assert.equal(sent.get('stop')!.kind, 'gallery')
})

test('a download sent as failed that works on Retry is sent again, with the item it became; the same state is never sent twice', async () => {
  const {history, server} = await open(1_000)
  const job: LocalDownload = {id: 'r', url: 'https://x/r', status: 'failed', kind: 'video', createdAt: 2_000, startedAt: 2_000}
  await history.note([job])
  await history.note([job])
  await history.note([{...job, status: 'completed', completedAt: 9_000, itemId: 'item-r'}])
  const sent = server.posts.flat().filter((r) => r.id === 'r')
  assert.deepEqual(sent.map((r) => r.state), ['failed', 'completed'])
  assert.equal(sent[1].itemId, 'item-r')
  assert.equal(sent[1].picture, 'item:item-r')
})

test('a finished download sent before its library item was known is sent once more when it is', async () => {
  const {history, server} = await open(1_000)
  const job: LocalDownload = {id: 'late', url: 'https://x/l', status: 'completed', createdAt: 2_000, completedAt: 3_000}
  await history.note([job])
  await history.note([{...job, itemId: 'item-late'}])
  await history.note([{...job, itemId: 'item-late'}])
  const sent = server.posts.flat().filter((r) => r.id === 'late')
  assert.deepEqual(sent.map((r) => r.itemId), [undefined, 'item-late'])
})

test('a removal made offline is sent after a restart; a removal of this PC\'s own record on another device is reported', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-history-'))
  const file = path.join(dir, 'history.json')
  const deleted: string[] = []
  let tombstones: {id: string; removed: true}[] = []
  const client = {
    async json<T>(method: string, route: string): Promise<T> {
      if (method === 'DELETE') return deleted.push(decodeURIComponent(route.split('/').pop()!)), {} as T
      if (method === 'GET') return {cursor: 2, records: tombstones} as T
      return {cursor: 1, added: 1} as T
    },
  }
  let up = false
  const gone: string[][] = []
  const first = await HistoryClient.open({file, client: client as never, reachable: () => up, deviceName: 'Desk PC', changed: () => {}, now: () => 1_000})
  await first.remove('old-record')
  assert.deepEqual(deleted, [], 'offline: nothing sent yet')
  up = true
  const again = await HistoryClient.open({file, client: client as never, reachable: () => up, deviceName: 'Desk PC', changed: () => {}, now: () => 1_000, removedElsewhere: (ids) => gone.push(ids)})
  await again.note([{id: 'mine', url: 'https://x/m', status: 'completed', createdAt: 2_000, completedAt: 3_000}])
  assert.deepEqual(deleted, ['old-record'], 'sent after the restart')
  tombstones = [{id: 'mine', removed: true}, {id: 'someone-else', removed: true}]
  await again.sync()
  assert.deepEqual(gone, [['mine']], 'only this PC\'s own record is reported')
})

test('the server takes a record again when it ended later in another state, never an older one or a removed one', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-history-store-'))
  const store = await HistoryStore.open(path.join(dir, 'p.json'))
  const base = {id: 'a', url: 'https://x', ranOn: 'Pixel', where: 'device' as const}
  assert.equal(await store.add([{...base, state: 'failed', finishedAt: 10}]), 1)
  assert.equal(await store.add([{...base, state: 'failed', finishedAt: 20}]), 0, 'same state: nothing new')
  assert.equal(await store.add([{...base, state: 'completed', finishedAt: 5}]), 0, 'older: ignored')
  assert.equal(await store.add([{...base, state: 'completed', finishedAt: 30}]), 1)
  assert.equal(store.get('a')!.state, 'completed')
  assert.equal(await store.add([{...base, state: 'completed', finishedAt: 30, itemId: 'i'}]), 1, 'the same state, now naming its item')
  assert.equal(await store.add([{...base, state: 'completed', finishedAt: 30, itemId: 'i'}]), 0)
  await store.remove('a')
  assert.equal(await store.add([{...base, state: 'failed', finishedAt: 40}]), 0, 'a removed record stays removed')
})

test('the server keeps a known kind and drops any other value', () => {
  const base = {id: 'a', url: 'https://x', ranOn: 'Pixel', finishedAt: 1, state: 'completed', where: 'device'}
  assert.equal(cleanRecord({...base, kind: 'audio'})!.kind, 'audio')
  assert.equal(cleanRecord({...base, kind: 'podcast'})!.kind, undefined)
})
