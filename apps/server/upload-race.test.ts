import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import type http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {PassThrough} from 'node:stream'
import {test} from 'node:test'
import {receiveFile} from './routes/syncFiles.js'

test('two uploads to the same place at once: the first one that finishes stays, the other is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-race-'))
  const target = path.join(dir, 'Song.mp3')
  const upload = (text: string) => {
    const body = new PassThrough()
    const done = receiveFile(body as unknown as http.IncomingMessage, target, createHash('sha256').update(text).digest('hex'), text.length)
    return {body, done, text}
  }
  const first = upload('the first song')
  const second = upload('another song!!')
  await new Promise((resolve) => setTimeout(resolve, 50)) // both looked, and the place was free
  first.body.end(first.text)
  await first.done
  second.body.end(second.text)
  await assert.rejects(second.done, /already there/)
  assert.equal(fs.readFileSync(target, 'utf8'), 'the first song')
  assert.deepEqual(fs.readdirSync(dir), ['Song.mp3'], 'no part file is left')
})
