import assert from 'node:assert/strict'
import path from 'node:path'
import {test} from 'node:test'
import {targetInside} from './personSync.js'

const root = path.resolve('keepfin-root')
const roots = [path.join(root, 'Music')]

test('a device path is accepted only inside a space the person owns', () => {
  assert.equal(targetInside(root, roots, 'Music/a/b.mp3'), path.join(root, 'Music', 'a', 'b.mp3'))
  for (const bad of ['Videos/a.mp4', '../x', 'Music/../../x', 'Music', '', '/abs', 'C:\\x', 'Music/a\0b', 5, undefined]) assert.equal(targetInside(root, roots, bad), undefined, String(bad))
})
