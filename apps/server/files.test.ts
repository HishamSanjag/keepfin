import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readdirSync, writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-files-'))

test('a missing file reads as the fallback', () => {
  assert.deepEqual(readJson(path.join(dir(), 'a.json'), {x: 1}), {x: 1})
})

test('a write replaces the file and leaves no temp file', () => {
  const d = dir()
  const file = path.join(d, 'sub', 'a.json')
  writeJsonAtomic(file, {a: 1})
  writeJsonAtomic(file, {a: 2})
  assert.deepEqual(readJson(file, null), {a: 2})
  assert.deepEqual(readdirSync(path.dirname(file)), ['a.json'])
})

test('a damaged file throws instead of reading as empty', () => {
  const file = path.join(dir(), 'a.json')
  writeFileSync(file, '{oops')
  assert.throws(() => readJson(file, {}), /damaged/)
})
