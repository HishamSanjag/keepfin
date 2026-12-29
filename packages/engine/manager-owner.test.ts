// Job owners (Keepfin Server): every way a job is made stamps who made it, and a person steers only their own.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import type {FormatRequest, Request} from '../shared/contracts.js'
import {mayActOn, stampFor, type JobCaller} from '../shared/jobsFor.js'
import {DownloadManager} from './manager.js'
import {asPerson} from './manager/actor.js'
import {assertMayAct, STEERING_REFUSAL} from './ownership.js'
import {FakeEngine} from './fake-engine.js'

const video: FormatRequest = {type: 'video', codec: 'auto', container: 'mp4'}
const mia: JobCaller = {personId: 'mia', role: 'person'}
const owner: JobCaller = {personId: 'local', role: 'owner'}

async function setup(queueJson?: unknown) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-owner-'))
  const store = path.join(dir, 'queue.json')
  if (queueJson) await fs.writeFile(store, JSON.stringify(queueJson))
  const engine = new FakeEngine()
  const manager = new DownloadManager({store, defaultOutDir: path.join(dir, 'downloads'), engine, snapshotDelay: 5, progressInterval: 20})
  await manager.init()
  return {dir, store, manager, cleanup: async () => { await manager.close(); await fs.rm(dir, {recursive: true, force: true}) }}
}
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (check()) return
    await delay(10)
  }
  throw new Error('Timed out')
}
const owners = (manager: DownloadManager) => manager.snapshot().jobs.map((job) => job.owner)
const op = (name: string, id: unknown): Request => ({op: name, id}) as unknown as Request

test('a single download is stamped with the person who made it; the primary person has no stamp', async () => {
  const f = await setup()
  try {
    await asPerson(stampFor('mia', 'local'), () => f.manager.inspect('https://vimeo.com/1'))
    await f.manager.inspect('https://vimeo.com/2')
    await asPerson(stampFor('mia', 'local'), () => f.manager.enqueue('https://vimeo.com/1', video))
    await asPerson(stampFor('local', 'local'), () => f.manager.enqueue('https://vimeo.com/2', video))
    assert.deepEqual(owners(f.manager), ['mia', undefined])
    assert.equal(f.manager.jobOwner(f.manager.snapshot().jobs[0].id), 'mia')
    await waitFor(() => f.manager.snapshot().jobs.every((job) => job.status === 'completed'))
    // the stamp is saved and survives a restart
    await f.manager.close()
    const saved = JSON.parse(await fs.readFile(f.store, 'utf8'))
    const jobs = Array.isArray(saved) ? saved : saved.jobs
    assert.deepEqual(jobs.map((job: {owner?: string}) => job.owner), ['mia', undefined])
  } finally {
    await f.cleanup()
  }
})

test('a collection review belongs to who opened it: nobody else reads, stops or downloads from it', async () => {
  const f = await setup()
  const mia = <T>(work: () => T) => asPerson('mia', work)
  const sam = <T>(work: () => T) => asPerson('sam', work)
  try {
    mia(() => f.manager.startDiscovery('https://example.com/list', 'd1'))
    assert.equal(f.manager.discoveryOwner('d1'), 'mia')
    await waitFor(() => mia(() => f.manager.discoveryState('d1').state) === 'completed')
    const urls = mia(() => f.manager.discoveryState('d1').entries.slice(0, 2).map((entry) => entry.url))
    for (const other of [sam, <T>(work: () => T) => asPerson(undefined, work)]) {
      assert.throws(() => other(() => f.manager.discoveryState('d1')), /expired/)
      assert.throws(() => other(() => f.manager.discoveryMore('d1')), /expired/)
      assert.equal(other(() => f.manager.cancelDiscovery('d1')), null)
      await assert.rejects(other(() => f.manager.enqueueDiscovered('d1', urls, '720')), /expired/)
    }
    await mia(() => f.manager.enqueueDiscovered('d1', urls, '720'))
    assert.deepEqual(owners(f.manager), ['mia', 'mia'])
    // background work (a follow check) has no person: no stamp
    await f.manager.startDiscovery('https://example.com/other', 'd2')
    await waitFor(() => f.manager.discoveryState('d2').state === 'completed')
    await f.manager.enqueueDiscovered('d2', [f.manager.discoveryState('d2').entries[0].url], '720')
    assert.equal(owners(f.manager)[2], undefined)
    // one person's many reviews never push out another's
    for (let i = 0; i < 9; i++) {
      sam(() => f.manager.startDiscovery('https://example.com/more', `s${i}`))
      await waitFor(() => sam(() => f.manager.discoveryState(`s${i}`).state) === 'completed')
    }
    assert.throws(() => sam(() => f.manager.discoveryState('s0')), /expired/)
    assert.equal(mia(() => f.manager.discoveryState('d1').state), 'completed')
  } finally {
    await f.cleanup()
  }
})

test('an old queue.json loads with no owners', async () => {
  const f = await setup({version: 2, jobs: [{id: 'a', url: 'https://vimeo.com/9', title: 'Old', label: 'Best', format: video, options: {}, status: 'completed', percent: 100, createdAt: 1}]})
  try {
    assert.equal(f.manager.snapshot().jobs.length, 1)
    assert.equal(f.manager.snapshot().jobs[0].owner, undefined)
  } finally {
    await f.cleanup()
  }
})

test('a person clears only their own finished downloads; the owner clears all', async () => {
  const f = await setup()
  try {
    await asPerson('mia', () => f.manager.inspect('https://vimeo.com/1'))
    await f.manager.inspect('https://vimeo.com/2')
    await asPerson('sam', () => f.manager.inspect('https://vimeo.com/3'))
    await asPerson('mia', () => f.manager.enqueue('https://vimeo.com/1', video))
    await asPerson(undefined, () => f.manager.enqueue('https://vimeo.com/2', video))
    await asPerson('sam', () => f.manager.enqueue('https://vimeo.com/3', video))
    await waitFor(() => f.manager.snapshot().jobs.every((job) => job.status === 'completed'))
    await f.manager.clear((job) => mayActOn(job, mia, 'local'))
    assert.deepEqual(owners(f.manager), [undefined, 'sam'])
    await f.manager.clear((job) => mayActOn(job, owner, 'local'))
    assert.equal(f.manager.snapshot().jobs.length, 0)
  } finally {
    await f.cleanup()
  }
})

test('a person may steer only their own downloads and collections; owners steer all', async () => {
  const f = await setup()
  try {
    await asPerson('mia', () => f.manager.inspect('https://vimeo.com/1'))
    await f.manager.inspect('https://vimeo.com/2')
    await asPerson('mia', () => f.manager.enqueue('https://vimeo.com/1', video))
    await f.manager.enqueue('https://vimeo.com/2', video)
    const [mine, theirs] = f.manager.snapshot().jobs.map((job) => job.id)
    const check = (name: string, id: string, caller = mia) => () => assertMayAct(op(name, id), caller, 'local', f.manager)
    for (const name of ['cancel', 'pause', 'resume', 'retry', 'saveAgain', 'remove', 'moveUp', 'deleteFile', 'open', 'reveal', 'removeFailed']) {
      assert.doesNotThrow(check(name, mine), name)
      assert.throws(check(name, theirs), new RegExp(STEERING_REFUSAL), name)
      assert.doesNotThrow(check(name, theirs, owner), name)
    }
    // the primary person acting as a "person" still owns the unstamped jobs
    assert.doesNotThrow(check('cancel', theirs, {personId: 'local', role: 'person'}))
    assert.doesNotThrow(() => assertMayAct(op('cancel', 'nope'), mia, 'local', f.manager))
    assert.doesNotThrow(() => assertMayAct({op: 'state'} as Request, mia, 'local', f.manager))
  } finally {
    await f.cleanup()
  }
})

test('group steering needs every job of the group to be theirs', async () => {
  const f = await setup()
  try {
    await asPerson('mia', async () => {
      f.manager.startDiscovery('https://example.com/list', 'd1')
      await waitFor(() => f.manager.discoveryState('d1').state === 'completed')
      await f.manager.enqueueDiscovered('d1', f.manager.discoveryState('d1').entries.slice(0, 2).map((entry) => entry.url), '720')
    })
    const group = f.manager.snapshot().jobs[0].group!.id
    assert.doesNotThrow(() => assertMayAct(op('pauseGroup', group), mia, 'local', f.manager))
    // one job of the set belongs to someone else
    ;(f.manager.jobsOf(group)[1] as {owner?: string}).owner = 'sam'
    for (const name of ['pauseGroup', 'resumeGroup', 'cancelGroup', 'retryGroup', 'removeGroup', 'openGroupLink'])
      assert.throws(() => assertMayAct(op(name, group), mia, 'local', f.manager), new RegExp(STEERING_REFUSAL), name)
  } finally {
    await f.cleanup()
  }
})
