import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hlsRoute} from './hlsPlayback'
import {detectCaps} from './browserCaps'

test('a browser with its own HLS uses it; otherwise hls.js; without Media Source nothing can play', () => {
  assert.equal(hlsRoute({nativeHls: true, mediaSource: true}), 'native')
  assert.equal(hlsRoute({nativeHls: true, mediaSource: false}), 'native')
  assert.equal(hlsRoute({nativeHls: false, mediaSource: true}), 'hlsjs')
  assert.equal(hlsRoute({nativeHls: false, mediaSource: false}), 'none')
})

test('capabilities come from asking the browser about each codec and container', () => {
  const asked: string[] = []
  const caps = detectCaps((type) => {
    asked.push(type)
    return !type.includes('hvc1') && !type.includes('flac')
  })
  assert.deepEqual(caps.video, {h264: true, hevc: false, vp9: true, av1: true})
  assert.deepEqual(caps.audio, {aac: true, opus: true, mp3: true, flac: false})
  assert.deepEqual(caps.containers, {mp4: true, webm: true})
  assert.ok(asked.some((type) => type.includes('avc1')))
})
