// A finished server download and its history record are one entry: removing the record (here, on another device, or before an
// update that did not do this) also takes the finished download off this PC's list, so the Finished count never shows a row the list hides.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {ServerJobs} from './serverJobs.js'

const done = (requestId: string) => ({deviceId: 'server', deviceName: 'Your server', url: `https://x/${requestId}`, format: {}, requestId, createdAt: 1, updatedAt: Date.now(), state: 'completed', percent: 100})

test('removing a server download from the history removes its finished row, wherever it was removed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-jobs-history-'))
  const file = path.join(dir, 'jobs.json')
  await fs.writeFile(file, JSON.stringify({v: 1, jobs: ['before', 'here', 'elsewhere'].map(done)}))
  // removed from the history before this fix: the record is gone but the row stayed
  await fs.writeFile(path.join(dir, 'jobs-history.json'), JSON.stringify({v: 1, since: 0, cursor: 0, startedAt: 0, sent: ['before', 'own-download'], rows: []}))
  let tombstones: {id: string; removed: true}[] = []
  const client = {
    async json<T>(method: string): Promise<T> {
      return (method === 'GET' ? {cursor: 1, records: tombstones} : {}) as T
    },
  }
  const queueGone: string[][] = []
  const jobs = await ServerJobs.open({file, client: client as never, reachable: () => true, serverName: 'Your server', changed: () => undefined, removedElsewhere: (ids) => queueGone.push(ids)})
  const left = () => (jobs as unknown as {out: {list(): {requestId: string}[]}}).out.list().map((job) => job.requestId).sort()
  try {
    assert.deepEqual(left(), ['elsewhere', 'here'], 'the row left over from an earlier removal is gone')
    await jobs.historyRemove('here')
    assert.deepEqual(left(), ['elsewhere'])
    tombstones = [{id: 'elsewhere', removed: true}, {id: 'own-download', removed: true}]
    await jobs.historyList()
    assert.deepEqual(left(), [], 'removed on another device')
    assert.deepEqual(queueGone, [['own-download']], "only this PC's own download goes to the queue")
  } finally {
    jobs.close()
  }
})

test('a server download removed on another device while it runs again leaves the list when it ends, even after a restart', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-jobs-history-'))
  const file = path.join(dir, 'jobs.json')
  await fs.writeFile(file, JSON.stringify({v: 1, jobs: [{...done('again'), state: 'running', percent: 40}, {...done('later'), state: 'running', percent: 10}]}))
  let tombstones: {id: string; removed: true}[] = [{id: 'again', removed: true}, {id: 'later', removed: true}]
  const views: Record<string, {state: string; percent: number}> = {again: {state: 'running', percent: 50}, later: {state: 'running', percent: 50}}
  const client = {
    async json<T>(method: string, url: string): Promise<T> {
      if (url.startsWith('/v1/history')) return {cursor: 1, records: tombstones} as T
      if (url.startsWith('/v1/jobs?ids=')) return {requests: Object.fromEntries(Object.entries(views).map(([id, v]) => [id, {view: {requestId: id, ...v}}]))} as T
      return {} as T
    },
  }
  const open = () => ServerJobs.open({file, client: client as never, reachable: () => true, serverName: 'Your server', changed: () => undefined, pollMs: 10})
  const left = (jobs: ServerJobs) => (jobs as unknown as {out: {list(): {requestId: string}[]}}).out.list().map((job) => job.requestId).sort()
  const first = await open()
  try {
    await first.historyList()
    tombstones = []
    assert.deepEqual(left(first), ['again', 'later'], 'still running: the rows stay')
    views.again = {state: 'completed', percent: 100}
    for (let i = 0; i < 100 && left(first).includes('again'); i++) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(left(first), ['later'], 'it ended: its row goes, as the record did')
  } finally {
    first.close()
  }
  views.later = {state: 'completed', percent: 100}
  const second = await open()
  try {
    for (let i = 0; i < 100 && left(second).includes('later'); i++) await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(left(second), [], 'after a restart too')
  } finally {
    second.close()
  }
})
