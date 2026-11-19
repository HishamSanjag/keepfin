// A real host on a media folder: files put straight into Music are listed without any manual step.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {startHost, type Caller} from '../../packages/engine/host.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'

const alice: Caller = {personId: 'alice', role: 'owner'}

/** A one-second silent 8 kHz WAV. */
function wav(): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + 8000, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(8000, 40)
  return Buffer.concat([header, Buffer.alloc(8000, 7)])
}

test('files already in Music at start, and files dropped in later, are listed', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-scan-'))
  const config = path.join(root, 'config')
  const media = path.join(root, 'media')
  fs.mkdirSync(path.join(media, 'Music'), {recursive: true})
  fs.writeFileSync(path.join(media, 'Music', 'before.wav'), wav())
  fs.mkdirSync(config, {recursive: true})
  await ensureMediaFolder({config, media})
  const people = new People({dir: path.join(config, 'people')})
  const host = await startHost(serverPlatform({config, media, version: '1.0.0'}), () => {}, {primaryPersonId: 'alice', people})
  try {
    const listed = async () => ((await host.handle({op: 'libraryState'}, alice)) as LibrarySnapshot).items.map((entry) => path.basename(entry.path))
    const waitFor = async (name: string) => {
      for (let n = 0; n < 60; n++) {
        if ((await listed()).includes(name)) return
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
      assert.fail(`${name} was not listed`)
    }
    await waitFor('before.wav')
    fs.writeFileSync(path.join(media, 'Music', 'after.wav'), wav())
    await waitFor('after.wav')
  } finally {
    await host.close()
    people.closeAll()
    fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
  }
})
