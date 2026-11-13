import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import type {Job, PushEvent, Snapshot} from '../shared/contracts.js'
import {Personal, sharedFetchers} from './personal.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-personal-'))
const job = (id: string, status: Job['status'], owner?: string) => ({id, url: `https://example.com/${id}`, title: id, status, owner}) as unknown as Job
const snapshot = (jobs: Job[]) => ({jobs, settings: {library: {spaces: []}}}) as unknown as Snapshot

test('each owner\'s finished and failed downloads reach only their own list, and its pushes go to them', async () => {
  const pushed: {event: PushEvent; to: string}[] = []
  let current = snapshot([job('p1', 'downloading', 'bob'), job('c1', 'downloading', 'carol'), job('a1', 'downloading')])
  const personal = new Personal({
    folder: (id) => path.join(dir, id),
    primaryPersonId: () => 'alice',
    push: (event, to) => void pushed.push({event, to}),
    snapshot: () => current,
    artistHost: () => ({resolveChannel: async () => undefined, listReleases: async () => [], keep: async () => 0}),
  })
  personal.consume(current)
  const bob = await personal.forPerson('bob')
  const carol = await personal.forPerson('carol')
  current = snapshot([job('p1', 'failed', 'bob'), job('c1', 'downloading', 'carol'), job('a1', 'failed')])
  personal.consume(current)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(bob.activity.all().filter((entry) => entry.kind === 'failed').length, 1)
  assert.equal(carol.activity.all().length, 0)
  assert.ok(pushed.length > 0 && pushed.every((one) => one.event.type === 'activity' && one.to === 'bob'))
  await personal.close()
  assert.ok(fs.existsSync(path.join(dir, 'bob', 'activity.json')))
})

test('a shared artist is looked up once for everyone, and a manual check reads it again', async () => {
  let channels = 0
  let pages = 0
  const fetchers = sharedFetchers({
    resolveChannel: async () => (channels++, 'UCabcdefghijklmnopqrstuv'),
    listReleases: async () => (pages++, []),
  })
  await Promise.all([fetchers.resolveChannel('A', 'a'), fetchers.resolveChannel('A', 'a')])
  await Promise.all([fetchers.listReleases('UC1'), fetchers.listReleases('UC1')])
  await fetchers.listReleases('UC1')
  assert.deepEqual([channels, pages], [1, 1])
  await fetchers.listReleases('UC1', true)
  assert.equal(pages, 2)
})

test('the release cache expires after twelve hours and forgets failures', async () => {
  let clock = 0
  let pages = 0
  let fail = true
  const fetchers = sharedFetchers(
    {
      resolveChannel: async () => undefined,
      listReleases: async () => {
        pages++
        if (fail) throw new Error('offline')
        return []
      },
    },
    () => clock,
  )
  await assert.rejects(fetchers.listReleases('UC1'))
  fail = false
  await fetchers.listReleases('UC1')
  clock = 12 * 3_600_000 - 1
  await fetchers.listReleases('UC1')
  assert.equal(pages, 2)
  clock = 12 * 3_600_000
  await fetchers.listReleases('UC1')
  assert.equal(pages, 3)
})
