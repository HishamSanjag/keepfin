import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fineRate, formatFrameTime, fpsFromFrameGap, parseTime, setLoopPoint, stepFrame, usableFps} from './videoFrames.js'

test('frame time reads mm:ss.ff and h:mm:ss.ff', () => {
  assert.equal(formatFrameTime(84.6, 30), '01:24.18')
  assert.equal(formatFrameTime(0, 30), '00:00.00')
  assert.equal(formatFrameTime(3723.5, 24), '1:02:03.12')
  assert.equal(formatFrameTime(1.999, 30), '00:01.29')
})

test('go to time: seconds, mm:ss, h:mm:ss and frames after the dot', () => {
  assert.equal(parseTime('75', 30), 75)
  assert.equal(parseTime('1:02', 30), 62)
  assert.equal(parseTime('1:02.15', 30), 62.5)
  assert.equal(parseTime('1:02:03.12', 24), 3723.5)
  assert.equal(parseTime(' 0:05 ', 30), 5)
  assert.equal(parseTime('1:75', 30), undefined)
  assert.equal(parseTime('1:02.30', 30), undefined, 'frame 30 does not exist at 30 fps')
  assert.equal(parseTime('abc', 30), undefined)
  assert.equal(parseTime('', 30), undefined)
})

test('a frame step lands on the next frame and reads back as it', () => {
  const next = stepFrame(84.6, 1, 30)
  assert.equal(formatFrameTime(next, 30), '01:24.19')
  assert.equal(formatFrameTime(stepFrame(next, -1, 30), 30), '01:24.18')
  assert.equal(stepFrame(0, -1, 30), 0, 'never before the start')
})

test('frame rate: stored value, snapped gap, default', () => {
  assert.equal(usableFps(25), 25)
  assert.equal(usableFps(undefined), 30)
  assert.equal(usableFps(0), 30)
  assert.equal(fpsFromFrameGap(1 / 24), 24)
  assert.equal(fpsFromFrameGap(1001 / 30000), 29.97)
  assert.equal(fpsFromFrameGap(0), undefined)
})

test('loop points: B must follow A, a new A after B starts over', () => {
  assert.deepEqual(setLoopPoint({}, 'a', 5), {a: 5})
  assert.deepEqual(setLoopPoint({a: 5}, 'b', 9), {a: 5, b: 9})
  assert.equal(setLoopPoint({a: 5}, 'b', 5.05), undefined)
  assert.equal(setLoopPoint({}, 'b', 9), undefined)
  assert.deepEqual(setLoopPoint({a: 5, b: 9}, 'a', 12), {a: 12})
})

test('fine speed stays 0.25 to 3 in 0.05 steps', () => {
  assert.equal(fineRate(0.1), 0.25)
  assert.equal(fineRate(5), 3)
  assert.equal(fineRate(1.234), 1.25)
})
