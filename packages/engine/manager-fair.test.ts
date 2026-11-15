// Fair download slots and each person's own sign-ins, through the real queue with a scripted engine.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {FormatRequest} from '../shared/contracts.js'
import type {CookieSource} from '../shared/policy.js'
import {DownloadManager} from './manager.js'
import type {PeopleRules} from './manager/people.js'
import {asPerson} from './manager/actor.js'
import {FakeEngine, finishImmediately} from './fake-engine.js'

const video: FormatRequest = {type: 'video', codec: 'auto', container: 'mp4'} as FormatRequest
const everyone: PeopleRules = {routesFor: () => undefined, visibleFor: () => undefined, mayAdd: () => true}
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

async function setup(people?: PeopleRules) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-fair-'))
  const engine = new FakeEngine()
  const manager = new DownloadManager({store: path.join(dir, 'queue.json'), defaultOutDir: path.join(dir, 'downloads'), engine, snapshotDelay: 5, progressInterval: 20, people})
  await manager.init()
  await manager.updateSettings({concurrency: 1})
  return {dir, engine, manager, cleanup: async () => (await manager.close(), fs.rm(dir, {recursive: true, force: true}))}
}

/** Holds every download until released, so the order they were picked in is what the engine saw. */
function gate(engine: FakeEngine) {
  const waits: (() => void)[] = []
  engine.script = async (task, ctx, events) => {
    await new Promise<void>((resolve) => waits.push(resolve))
    return finishImmediately(task, ctx, events)
  }
  // waits until a download is held at the gate (it has started), then lets it finish
  return async () => {
    for (let i = 0; i < 200 && !waits.length; i++) await tick()
    waits.shift()?.()
  }
}

const queueFor = async (manager: DownloadManager, owner: string | undefined, urls: string[]) => {
  for (const url of urls) {
    await asPerson(owner, () => manager.inspect(url))
    await asPerson(owner, () => manager.enqueue(url, video))
  }
}

test('one person: downloads start in exactly the queue order, and move up still goes first', async () => {
  const f = await setup()
  try {
    const release = gate(f.engine)
    await queueFor(f.manager, undefined, ['https://vimeo.com/1', 'https://vimeo.com/2', 'https://vimeo.com/3', 'https://vimeo.com/4'])
    const ids = f.manager.snapshot().jobs.map((job) => job.id)
    await f.manager.moveUp(ids[3])
    for (let i = 0; i < 4; i++) await release()
    assert.deepEqual(f.engine.downloads.map((task) => task.url.slice(-1)), ['1', '2', '4', '3'])
  } finally {
    await f.cleanup()
  }
})

test('one person with many queued does not starve another who queues one', async () => {
  const f = await setup(everyone)
  try {
    const release = gate(f.engine)
    await queueFor(f.manager, 'bob', ['https://vimeo.com/1', 'https://vimeo.com/2', 'https://vimeo.com/3', 'https://vimeo.com/4'])
    await queueFor(f.manager, 'amy', ['https://vimeo.com/9'])
    for (let i = 0; i < 5; i++) await release()
    // bob's first runs (nothing else was waiting); when it ends it is amy's turn, then bob's again
    assert.deepEqual(f.engine.downloads.map((task) => task.url.slice(-1)), ['1', '9', '2', '3', '4'])
  } finally {
    await f.cleanup()
  }
})

test('the total stays the concurrency setting', async () => {
  const f = await setup(everyone)
  try {
    await f.manager.updateSettings({concurrency: 2})
    const release = gate(f.engine)
    await queueFor(f.manager, 'bob', ['https://vimeo.com/1', 'https://vimeo.com/2', 'https://vimeo.com/3'])
    await queueFor(f.manager, 'amy', ['https://vimeo.com/9'])
    for (let i = 0; i < 200 && f.engine.downloads.length < 2; i++) await tick()
    await tick()
    assert.equal(f.engine.downloads.length, 2)
    assert.deepEqual(new Set(f.engine.downloads.map((task) => task.url.slice(-1))), new Set(['1', '2']))
    for (let i = 0; i < 4; i++) await release()
  } finally {
    await f.cleanup()
  }
})

test('inspect, download and discovery of a person use that person\'s sign-ins, and the first person\'s use the queue\'s own', async () => {
  const mine: Record<string, CookieSource> = {amy: {file: '/people/amy/cookies.txt'}, bob: {file: '/people/bob/cookies.txt'}}
  const f = await setup({...everyone, cookiesFor: (owner) => mine[owner]})
  try {
    const seen: Record<string, (CookieSource | undefined)[]> = {}
    const note = (key: string, cookies?: CookieSource) => void (seen[key] ??= []).push(cookies)
    const original = f.engine.inspect.bind(f.engine)
    f.engine.inspect = async (url, ctx) => (note(`inspect ${url.slice(-1)}`, ctx.cookies), original(url, ctx))
    f.engine.script = async (task, ctx, events) => (note(`download ${task.url.slice(-1)}`, ctx.cookies), finishImmediately(task, ctx, events))
    const discover = f.engine.discover.bind(f.engine)
    f.engine.discover = async (url, page, ctx, onEntry, onMeta) => (note(`discover ${url.at(-1)}`, ctx.cookies), discover(url, page, ctx, onEntry, onMeta))
    await queueFor(f.manager, 'amy', ['https://vimeo.com/1'])
    await queueFor(f.manager, 'bob', ['https://vimeo.com/2'])
    await queueFor(f.manager, undefined, ['https://vimeo.com/3'])
    await asPerson('amy', async () => f.manager.startDiscovery('https://example.com/a', 'dA'))
    await tick()
    await asPerson('bob', async () => f.manager.startDiscovery('https://example.com/b', 'dB'))
    await tick()
    for (let i = 0; i < 10 && Object.keys(seen).length < 8; i++) await tick()
    assert.deepEqual(seen['inspect 1'], [mine.amy])
    assert.deepEqual(seen['download 1'], [mine.amy], 'a job runs as the person who made it, not as whoever set the queue going')
    assert.deepEqual(seen['inspect 2'], [mine.bob])
    assert.deepEqual(seen['download 2'], [mine.bob])
    assert.deepEqual(seen['inspect 3'], [undefined])
    assert.deepEqual(seen['download 3'], [undefined])
    assert.deepEqual(seen['discover a'], [mine.amy])
    assert.deepEqual(seen['discover b'], [mine.bob])
  } finally {
    await f.cleanup()
  }
})

test('a link someone else inspected is not yours to download: each person has their own inspection', async () => {
  const f = await setup(everyone)
  try {
    await asPerson('amy', () => f.manager.inspect('https://vimeo.com/1'))
    await assert.rejects(asPerson('bob', () => f.manager.enqueue('https://vimeo.com/1', video)), /Inspect the link/)
    await asPerson('amy', () => f.manager.enqueue('https://vimeo.com/1', video))
  } finally {
    await f.cleanup()
  }
})

test('changing one person\'s sign-ins fences that person\'s inspections and leaves the others', async () => {
  const f = await setup(everyone)
  try {
    await asPerson('amy', () => f.manager.inspect('https://vimeo.com/1'))
    await asPerson('bob', () => f.manager.inspect('https://vimeo.com/2'))
    f.manager.invalidateMetadata('Cookies changed.', {owner: 'amy'})
    await assert.rejects(asPerson('amy', () => f.manager.enqueue('https://vimeo.com/1', video)), /Inspect the link/)
    await asPerson('bob', () => f.manager.enqueue('https://vimeo.com/2', video))
    // a change for everyone (proxy, the server's sign-ins) clears all
    await asPerson('bob', () => f.manager.inspect('https://vimeo.com/3'))
    f.manager.invalidateMetadata('Settings changed.')
    await assert.rejects(asPerson('bob', () => f.manager.enqueue('https://vimeo.com/3', video)), /Inspect the link/)
  } finally {
    await f.cleanup()
  }
})

test('a person over their limit cannot start a download, and the refusal queues nothing', async () => {
  let full = true
  const f = await setup({...everyone, checkRoom: (owner) => {
    if (owner === 'amy' && full) throw new Error('Your library is full (2.0 GB of 1.0 GB). Delete something or ask an owner for more space.')
  }})
  try {
    await asPerson('amy', () => f.manager.inspect('https://vimeo.com/1'))
    await assert.rejects(asPerson('amy', () => f.manager.enqueue('https://vimeo.com/1', video)), /Your library is full/)
    assert.equal(f.manager.snapshot().jobs.length, 0)
    await asPerson('bob', () => f.manager.inspect('https://vimeo.com/2'))
    await asPerson('bob', () => f.manager.enqueue('https://vimeo.com/2', video))
    full = false
    await asPerson('amy', () => f.manager.enqueue('https://vimeo.com/1', video))
  } finally {
    await f.cleanup()
  }
})
