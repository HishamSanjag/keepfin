// Real ffmpeg: a generated 10 s HEVC clip becomes HLS pieces a browser without HEVC can play.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import {run} from '../../../packages/engine/engine/process.js'
import type {LibraryEntry} from '../../../packages/engine/library/index.js'
import {PlayCache} from '../../../packages/engine/library/prepare.js'
import {readBanner} from '../../../packages/engine/library/probe.js'
import type {BrowserCaps} from '../../../packages/shared/playbackPlan.js'
import {StreamService} from './service.js'

const chromeLike: BrowserCaps = {video: {h264: true, hevc: false, vp9: true, av1: true}, audio: {aac: true, opus: true, mp3: true, flac: true}, containers: {mp4: true, webm: true}}
const safariLike: BrowserCaps = {...chromeLike, video: {h264: true, hevc: true, vp9: false, av1: false}}

/** A converter that was just stopped may still hold a file on Windows; the folder is temporary, so a failure here is not a test failure. */
const cleanUp = (dir: string) => {
  try {
    rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
  } catch {
    /* left in the temp folder */
  }
}

const skip = ffmpegPath ? false : 'ffmpeg is not installed'

test('a browser without HEVC gets HLS pieces: playlist, first piece, and a piece reached by a seek', {skip, timeout: 120_000}, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'keepfin-hls-'))
  const clip = path.join(dir, 'clip.mkv')
  const made = await run(ffmpegPath!, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip,
  ])
  assert.equal(made.code, 0, made.stderr)
  const entry = {id: 'abc12345', kind: 'video', path: clip} as LibraryEntry
  const cache = new PlayCache(path.join(dir, 'play-cache'), () => ffmpegPath!)
  const make = () => new StreamService({dir: path.join(dir, 'transcode'), ffmpeg: () => ffmpegPath!, limits: () => ({simultaneous: 2, cacheBytes: 1e9}), cache, lookup: (id) => (id === entry.id ? entry : undefined)})
  const service = make()
  try {
    const answer = await service.prepare(entry, chromeLike)
    assert.ok('url' in answer && answer.hls?.endsWith('/hls/abc12345/original/index.m3u8'), JSON.stringify(answer))
    assert.equal('url' in answer && answer.video, 'hevc')
    assert.deepEqual('url' in answer && answer.qualities?.map((q) => [q.id, q.hls]), [['original', true]])

    const playlist = await service.respond({url: 'keepfin-media://hls/abc12345/original/index.m3u8', method: 'GET'})
    assert.equal(playlist.status, 200)
    assert.match(playlist.headers.get('content-type') ?? '', /mpegurl/)
    const text = await playlist.text()
    assert.equal(text.split('\n').filter((line) => line.startsWith('#EXTINF')).length, 2)
    assert.ok(text.includes('seg-00001.ts') && text.includes('#EXT-X-ENDLIST'))

    const first = await service.respond({url: 'keepfin-media://hls/abc12345/original/seg-00000.ts', method: 'GET'})
    assert.equal(first.status, 200)
    const firstFile = path.join(dir, 'piece0.ts')
    writeFileSync(firstFile, Buffer.from(await first.arrayBuffer()))
    const read = await readBanner(ffmpegPath!, firstFile)
    assert.equal(read?.probe.video?.codec, 'h264')
    assert.equal(read?.probe.audio[0]?.codec, 'aac')
    assert.ok((read?.probe.duration ?? 0) > 5 && (read?.probe.duration ?? 99) < 8, `duration ${read?.probe.duration}`)

    // a fresh server asked for the second piece first starts the converter there
    const other = make()
    try {
      const rest = await other.respond({url: 'keepfin-media://hls/abc12345/original/seg-00001.ts', method: 'GET'})
      assert.equal(rest.status, 200)
      const restFile = path.join(dir, 'piece1.ts')
      writeFileSync(restFile, Buffer.from(await rest.arrayBuffer()))
      const second = await readBanner(ffmpegPath!, restFile)
      assert.equal(second?.probe.video?.codec, 'h264')
      assert.ok((second?.probe.duration ?? 0) > 3, `duration ${second?.probe.duration}`)
      assert.equal((await other.respond({url: 'keepfin-media://hls/abc12345/original/seg-00002.ts', method: 'GET'})).status, 404)
      assert.equal((await other.respond({url: 'keepfin-media://hls/nothere/original/index.m3u8', method: 'GET'})).status, 404)
      assert.equal((await other.respond({url: 'keepfin-media://hls/abc12345/bogus/index.m3u8', method: 'GET'})).status, 404)
    } finally {
      other.close()
    }
  } finally {
    service.close()
    cache.close()
    cleanUp(dir)
  }
})

test('a browser with HEVC gets the file repackaged without re-encoding, and lower sizes by HLS', {skip, timeout: 120_000}, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'keepfin-hls-'))
  const clip = path.join(dir, 'clip.mkv')
  const made = await run(ffmpegPath!, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=24:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
    '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip,
  ])
  assert.equal(made.code, 0, made.stderr)
  const entry = {id: 'def67890', kind: 'video', path: clip} as LibraryEntry
  const cache = new PlayCache(path.join(dir, 'play-cache'), () => ffmpegPath!)
  const service = new StreamService({dir: path.join(dir, 'transcode'), ffmpeg: () => ffmpegPath!, limits: () => ({simultaneous: 1, cacheBytes: 1e9}), cache, lookup: () => entry})
  try {
    const answer = await service.prepare(entry, safariLike)
    assert.ok('url' in answer)
    assert.equal(answer.url, 'keepfin-media://prepared/def67890')
    assert.equal(answer.remuxed, true)
    assert.equal(answer.hls, undefined)
    assert.deepEqual(answer.qualities?.map((q) => [q.id, q.hls]), [['original', false], ['480', true]])
  } finally {
    service.close()
    cache.close()
    cleanUp(dir)
  }
})
