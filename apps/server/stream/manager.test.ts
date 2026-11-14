import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {hlsArgs, segmentCount, segmentName, StreamBusy, StreamFailed, StreamManager, vodPlaylist, type ChildLike, type StreamSource} from './manager.js'

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-stream-'))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const arg = (args: string[], name: string) => args[args.indexOf(name) + 1]

type Fake = ChildLike & EventEmitter & {args: string[]; killed: boolean}
/** A converter that writes one piece every few milliseconds from `-start_number` to the end, like ffmpeg does, or fails at once. */
function fakeSpawn(options: {total: number; failWith?: number; every?: number}) {
  const spawns: Fake[] = []
  const spawn = (_command: string, args: string[]): Fake => {
    const child = new EventEmitter() as Fake
    child.args = args
    child.killed = false
    child.kill = () => {
      if (child.killed) return
      child.killed = true
      clearInterval(timer)
      child.emit('exit', null)
    }
    const pattern = arg(args, '-hls_segment_filename')
    let next = Number(arg(args, '-start_number'))
    mkdirSync(path.dirname(pattern), {recursive: true})
    const timer = setInterval(() => {
      if (options.failWith !== undefined) {
        clearInterval(timer)
        child.killed = true
        return void child.emit('exit', options.failWith)
      }
      if (next >= options.total) {
        clearInterval(timer)
        child.killed = true
        return void child.emit('exit', 0)
      }
      writeFileSync(path.join(path.dirname(pattern), segmentName(next++)), 'x'.repeat(100))
    }, options.every ?? 5)
    timer.unref()
    spawns.push(child)
    return child
  }
  return {spawn, spawns}
}

const source = (key = 'a-1-1', duration = 600): StreamSource => ({key, file: 'in.mkv', duration, height: 1080})
const open = (extra: {spawn: ReturnType<typeof fakeSpawn>['spawn']; simultaneous?: number; cacheBytes?: number; idleMs?: number; slotWaitMs?: number; watchMs?: number}, dir = tmp()) => ({
  dir,
  manager: new StreamManager({
    dir,
    ffmpeg: () => 'ffmpeg',
    limits: () => ({simultaneous: extra.simultaneous ?? 2, cacheBytes: extra.cacheBytes ?? 1e12}),
    spawn: extra.spawn,
    idleMs: extra.idleMs ?? 60_000,
    slotWaitMs: extra.slotWaitMs ?? 200,
    pieceWaitMs: 3000,
    pollMs: 10,
    watchMs: extra.watchMs ?? 1000,
  }),
})

test('the playlist covers the whole video from its length alone', () => {
  assert.equal(segmentCount(600), 100)
  assert.equal(segmentCount(601), 101)
  const lines = vodPlaylist(14).split('\n')
  assert.deepEqual(lines.filter((line) => line.startsWith('#EXTINF')), ['#EXTINF:6.000,', '#EXTINF:6.000,', '#EXTINF:2.000,'])
  assert.deepEqual(lines.filter((line) => line.startsWith('seg-')), ['seg-00000.ts', 'seg-00001.ts', 'seg-00002.ts'])
  assert.ok(lines.includes('#EXT-X-ENDLIST') && lines.includes('#EXT-X-PLAYLIST-TYPE:VOD'))
})

test('the converter command seeks to the piece, numbers from it and lowers the picture for a quality', () => {
  const args = hlsArgs(source(), '/c/x', '720', 50)
  assert.equal(arg(args, '-ss'), '300')
  assert.equal(arg(args, '-start_number'), '50')
  assert.equal(arg(args, '-output_ts_offset'), '300')
  assert.equal(arg(args, '-vf'), 'scale=-2:720,format=yuv420p')
  assert.equal(hlsArgs(source(), '/c/x', 'original', 0).includes('-ss'), false)
  assert.equal(arg(hlsArgs(source(), '/c/x', 'original', 0), '-vf'), 'format=yuv420p')
})

test('a piece starts the converter at that piece, and nothing runs before one is asked for', async () => {
  const fake = fakeSpawn({total: 100})
  const {manager} = open(fake)
  assert.equal(fake.spawns.length, 0)
  const file = await manager.segment(source(), 'original', 0)
  assert.ok(existsSync(file) && file.endsWith('seg-00000.ts'))
  assert.equal(fake.spawns.length, 1)
  assert.equal(arg(fake.spawns[0].args, '-start_number'), '0')
  manager.close()
})

test('viewers of the same video and size share one converter', async () => {
  const fake = fakeSpawn({total: 100})
  const {manager} = open(fake)
  const first = manager.segment(source(), '720', 0)
  await wait(30)
  const files = await Promise.all([first, manager.segment(source(), '720', 1), manager.segment(source(), '720', 2)])
  assert.equal(files.length, 3)
  assert.equal(fake.spawns.length, 1)
  await manager.segment(source(), '480', 0)
  assert.equal(fake.spawns.length, 2) // another size is another conversion
  manager.close()
})

test('a seek far ahead restarts the converter at the piece that is needed; a piece behind it does too', async () => {
  const fake = fakeSpawn({total: 100, every: 20})
  const {manager} = open(fake)
  await manager.segment(source(), 'original', 0)
  const far = await manager.segment(source(), 'original', 60)
  assert.ok(far.endsWith('seg-00060.ts'))
  assert.equal(fake.spawns.length, 2)
  assert.equal(fake.spawns[0].killed, true)
  assert.equal(arg(fake.spawns[1].args, '-ss'), '360')
  assert.equal(arg(fake.spawns[1].args, '-start_number'), '60')
  // behind the restart point: nothing there, so the converter starts again at it
  const back = await manager.segment(source(), 'original', 30)
  assert.ok(back.endsWith('seg-00030.ts'))
  assert.equal(fake.spawns.length, 3)
  assert.equal(arg(fake.spawns[2].args, '-start_number'), '30')
  manager.close()
})

test('a piece past the end is not found', async () => {
  const {manager} = open(fakeSpawn({total: 100}))
  await assert.rejects(() => manager.segment(source(), 'original', 100), (error) => error instanceof StreamFailed && error.missing)
  manager.close()
})

test('the converter stops when nobody fetched a piece for a while, and starts again on the next', async () => {
  const fake = fakeSpawn({total: 100, every: 30})
  const quiet = open({spawn: fake.spawn, idleMs: 150})
  await quiet.manager.segment(source(), 'original', 0)
  assert.equal(quiet.manager.running, 1)
  await wait(400)
  assert.equal(quiet.manager.running, 0)
  assert.equal(fake.spawns[0].killed, true)
  // the piece it made is still in the cache; the next one starts a new process
  assert.ok(existsSync(path.join(quiet.dir, 'a-1-1', 'original', 'seg-00000.ts')))
  await quiet.manager.segment(source(), 'original', 90)
  assert.equal(fake.spawns.length, 2)
  quiet.manager.close()
})

test('the converter stops when it is far ahead of the viewer, so a long video is not converted at once', async () => {
  const fake = fakeSpawn({total: 100, every: 2})
  const {manager, dir} = open({spawn: fake.spawn, watchMs: 20})
  await manager.segment(source(), 'original', 0)
  await wait(600)
  assert.equal(fake.spawns[0].killed, true)
  assert.equal(manager.running, 0)
  // the viewer catches up: the piece after the last one starts it again
  const files = [...Array(100).keys()].filter((n) => existsSync(path.join(dir, 'a-1-1', 'original', segmentName(n))))
  assert.ok(files.length < 40, `converted ${files.length} pieces`)
  const next = await manager.segment(source(), 'original', files.length)
  assert.ok(next.endsWith(segmentName(files.length)))
  assert.equal(fake.spawns.length, 2)
  manager.close()
})

test('the number of simultaneous conversions is limited; a request waits for a slot and then gives up', async () => {
  const fake = fakeSpawn({total: 100, every: 50})
  const {manager} = open({spawn: fake.spawn, simultaneous: 1, slotWaitMs: 150})
  await manager.segment(source('a-1-1'), 'original', 0)
  await assert.rejects(() => manager.segment(source('b-1-1'), 'original', 0), StreamBusy)
  assert.equal(fake.spawns.length, 1)
  assert.equal(manager.running, 1)
  manager.close()
})

test('a request gets the slot when another conversion stops in time', async () => {
  const fake = fakeSpawn({total: 100, every: 50})
  const {manager} = open({spawn: fake.spawn, simultaneous: 1, slotWaitMs: 2000, idleMs: 200})
  await manager.segment(source('a-1-1'), 'original', 0)
  const second = await manager.segment(source('b-1-1'), 'original', 0)
  assert.ok(second.includes('b-1-1'))
  assert.equal(fake.spawns.length, 2)
  manager.close()
})

test('a converter that keeps failing ends the request instead of starting over for ever', async () => {
  const fake = fakeSpawn({total: 100, failWith: 1})
  const {manager} = open(fake)
  await assert.rejects(() => manager.segment(source(), 'original', 0), StreamFailed)
  assert.ok(fake.spawns.length <= 3)
  manager.close()
})

test('the cache is cut back to its size, oldest first, and never the conversion that is running', async () => {
  const dir = tmp()
  const old = (key: string, age: number, size = 1000) => {
    const folder = path.join(dir, key, 'original')
    mkdirSync(folder, {recursive: true})
    const file = path.join(folder, 'seg-00000.ts')
    writeFileSync(file, 'x'.repeat(size))
    const at = new Date(Date.now() - age * 1000)
    utimesSync(file, at, at)
  }
  old('oldest-1-1', 300)
  old('older-1-1', 200)
  old('newer-1-1', 100)
  const fake = fakeSpawn({total: 100, every: 50})
  const {manager} = open({spawn: fake.spawn, cacheBytes: 1500}, dir)
  await manager.prune()
  assert.equal(existsSync(path.join(dir, 'oldest-1-1')), false)
  assert.equal(existsSync(path.join(dir, 'older-1-1')), false)
  assert.equal(existsSync(path.join(dir, 'newer-1-1')), true)
  // a running conversion is kept even when it alone is over the limit
  const live = open({spawn: fake.spawn, cacheBytes: 1}, dir)
  await live.manager.segment(source('live-1-1'), 'original', 0)
  await live.manager.prune()
  assert.equal(existsSync(path.join(dir, 'live-1-1', 'original')), true)
  assert.equal(existsSync(path.join(dir, 'newer-1-1')), false)
  manager.close()
  live.manager.close()
  rmSync(dir, {recursive: true, force: true})
})
