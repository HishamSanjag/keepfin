import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decidePlayback, parseCaps, qualityChoices, type BrowserCaps} from './playbackPlan.js'

const caps = (over: {video?: Partial<BrowserCaps['video']>; audio?: Partial<BrowserCaps['audio']>; containers?: Partial<BrowserCaps['containers']>} = {}): BrowserCaps => ({
  video: {h264: true, hevc: false, vp9: true, av1: true, ...over.video},
  audio: {aac: true, opus: true, mp3: true, flac: true, ...over.audio},
  containers: {mp4: true, webm: true, ...over.containers},
})
const chrome = caps()
const safari = caps({video: {hevc: true, vp9: false, av1: false}, audio: {opus: false}, containers: {webm: false}})
const bare = caps({video: {h264: false, vp9: false, av1: false}, audio: {aac: false, opus: false, mp3: false, flac: false}, containers: {mp4: false, webm: false}})

const decide = (ext: string, video: string | undefined, audio: string | undefined, c: BrowserCaps) => decidePlayback({ext, video, audio}, c)

test('files a browser can open are played directly', () => {
  assert.deepEqual(decide('mp4', 'h264', 'aac', chrome), {kind: 'direct'})
  assert.deepEqual(decide('webm', 'vp9', 'opus', chrome), {kind: 'direct'})
  assert.deepEqual(decide('mov', 'h264', 'aac', chrome), {kind: 'direct'})
  assert.deepEqual(decide('mp4', 'hevc', 'aac', safari), {kind: 'direct'})
  assert.deepEqual(decide('mp3', undefined, 'mp3', chrome), {kind: 'direct'})
  assert.deepEqual(decide('flac', undefined, 'flac', chrome), {kind: 'direct'})
  assert.deepEqual(decide('wav', undefined, 'pcm_s16le', chrome), {kind: 'direct'})
  assert.deepEqual(decide('mp4', 'h264', undefined, chrome), {kind: 'direct'})
})

test('a container the browser lacks, with codecs it plays, is repackaged without re-encoding', () => {
  assert.deepEqual(decide('mkv', 'h264', 'aac', chrome), {kind: 'remux', target: 'mp4'})
  assert.deepEqual(decide('mkv', 'vp9', 'opus', chrome), {kind: 'remux', target: 'webm'})
  assert.deepEqual(decide('mkv', 'hevc', 'aac', safari), {kind: 'remux', target: 'mp4'})
  assert.deepEqual(decide('avi', 'h264', 'mp3', chrome), {kind: 'remux', target: 'mp4'})
  assert.deepEqual(decide('ts', 'h264', 'aac', chrome), {kind: 'remux', target: 'mp4'})
  assert.deepEqual(decide('mka', undefined, 'opus', chrome), {kind: 'remux', target: 'webm'})
})

test('a codec the browser cannot decode is converted', () => {
  assert.deepEqual(decide('mp4', 'hevc', 'aac', chrome), {kind: 'transcode', part: 'video'})
  assert.deepEqual(decide('mkv', 'hevc', 'aac', chrome), {kind: 'transcode', part: 'video'})
  assert.deepEqual(decide('mkv', 'vp9', 'opus', safari), {kind: 'transcode', part: 'video'})
  assert.deepEqual(decide('mkv', 'mpeg4', 'mp3', chrome), {kind: 'transcode', part: 'video'})
  assert.deepEqual(decide('mp4', 'h264', 'aac', bare), {kind: 'transcode', part: 'video'})
})

test('sound the browser cannot decode is converted to AAC, and the picture is not touched when there is none', () => {
  assert.deepEqual(decide('flac', undefined, 'flac', caps({audio: {flac: false}})), {kind: 'transcode', part: 'audio'})
  assert.deepEqual(decide('m4a', undefined, 'alac', chrome), {kind: 'transcode', part: 'audio'})
  assert.deepEqual(decide('wma', undefined, 'wmav2', chrome), {kind: 'transcode', part: 'audio'})
  assert.deepEqual(decide('mka', undefined, 'dts', chrome), {kind: 'transcode', part: 'audio'})
})

test('video with sound the browser cannot decode is converted as video', () => {
  assert.deepEqual(decide('mkv', 'h264', 'ac3', chrome), {kind: 'transcode', part: 'video'})
  assert.deepEqual(decide('mp4', 'h264', 'eac3', chrome), {kind: 'transcode', part: 'video'})
})

test('codec by capability matrix', () => {
  for (const codec of ['h264', 'hevc', 'vp9', 'av1'] as const) {
    for (const on of [true, false]) {
      const c = caps({video: {h264: false, hevc: false, vp9: false, av1: false, [codec]: on}})
      const result = decide('mp4', codec, 'aac', c)
      assert.equal(result.kind, on ? 'direct' : 'transcode', `${codec} ${on}`)
    }
  }
  for (const codec of ['aac', 'opus', 'mp3', 'flac'] as const) {
    for (const on of [true, false]) {
      const c = caps({audio: {aac: false, opus: false, mp3: false, flac: false, [codec]: on}})
      const result = decide('mkv', undefined, codec, c)
      assert.notEqual(result.kind, on ? 'unsupported' : 'direct', `${codec} ${on}`)
      if (!on) assert.deepEqual(result, {kind: 'transcode', part: 'audio'})
    }
  }
})

test('a file with nothing to play is unsupported', () => {
  assert.equal(decide('bin', undefined, undefined, chrome).kind, 'unsupported')
})

test('quality choices: the original and every size below the source', () => {
  assert.deepEqual(qualityChoices(2160).map((q) => q.id), ['original', '1080', '720', '480'])
  assert.deepEqual(qualityChoices(1080).map((q) => q.id), ['original', '720', '480'])
  assert.deepEqual(qualityChoices(720).map((q) => q.id), ['original', '480'])
  assert.deepEqual(qualityChoices(480).map((q) => q.id), ['original'])
  assert.deepEqual(qualityChoices(undefined).map((q) => q.id), ['original', '1080', '720', '480'])
})

test('parseCaps takes only complete boolean reports', () => {
  assert.deepEqual(parseCaps(chrome), chrome)
  assert.equal(parseCaps(undefined), undefined)
  assert.equal(parseCaps({...chrome, video: {...chrome.video, hevc: 'yes'}}), undefined)
  assert.equal(parseCaps({video: chrome.video, audio: chrome.audio}), undefined)
  assert.deepEqual(parseCaps({...chrome, extra: 1}), chrome)
})
