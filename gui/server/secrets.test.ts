import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {fileSecretBox} from './secrets.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kf-secret-'))

test('a secret round-trips and the key is reused', () => {
  const file = path.join(tmp(), 'server', 'secret.key')
  const box = fileSecretBox(file)
  const blob = box.encrypt('token-123')
  assert.ok(!blob.toString('utf8').includes('token-123'))
  assert.equal(box.decrypt(blob), 'token-123')
  assert.equal(fileSecretBox(file).decrypt(blob), 'token-123')
  assert.equal(fs.statSync(file).size, 32)
})

test('a tampered or foreign blob is refused', () => {
  const box = fileSecretBox(path.join(tmp(), 'a.key'))
  const blob = box.encrypt('x')
  blob[blob.length - 1] ^= 1
  assert.throws(() => box.decrypt(blob))
  assert.throws(() => fileSecretBox(path.join(tmp(), 'b.key')).decrypt(box.encrypt('y')))
})

test('the key file is private', {skip: process.platform === 'win32'}, () => {
  const file = path.join(tmp(), 'secret.key')
  fileSecretBox(file)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})
