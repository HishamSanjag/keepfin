import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {PlayCache} from './prepare.js'

test('a prepared file is found by its item id, including ids with dashes (the Keepfin folder uses UUIDs)', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'keepfin-play-cache-'))
  const cache = new PlayCache(dir, () => undefined)
  try {
    const id = '14a12666-952d-49ef-b826-22c5648b01fc'
    writeFileSync(path.join(dir, `${id}-10-1.mp4`), 'x')
    assert.equal(await cache.path(id), path.join(dir, `${id}-10-1.mp4`))
    assert.equal(await cache.path('0123456789abcdef'), undefined)
    assert.equal(await cache.path('../escape-1234'), undefined)
    assert.equal(await cache.path('short'), undefined)
  } finally {
    cache.close()
    rmSync(dir, {recursive: true, force: true})
  }
})
