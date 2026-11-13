import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {loadProfiles} from '../desktop/store/profiles.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kf-plat-'))

test('the platform points at the config and media roots and leaves desktop-only members out', () => {
  const config = tmp()
  const media = tmp()
  let exited = 0
  const p = serverPlatform({config, media, version: '1.2.3', exit: () => exited++})
  assert.equal(p.paths.userData, config)
  assert.equal(p.paths.music, media)
  assert.equal(p.appVersion, '1.2.3')
  assert.equal(p.packaged, true)
  assert.equal(p.tools.electron, false)
  assert.equal(p.notifications.supported, false)
  for (const name of ['openExternal', 'openPath', 'signInWindow', 'pickFiles', 'updates', 'firewall'] as const) assert.equal(p[name], undefined)
  assert.equal(p.focused(), false)
  p.relaunch()
  p.quit()
  assert.equal(exited, 2)
  const blob = p.secretBox.encrypt('a')
  assert.equal(p.signInVault.decrypt(p.signInVault.encrypt('b')), 'b')
  assert.equal(p.secretBox.decrypt(blob), 'a')
  assert.equal(p.resizeImage({mime: 'image/png', bytes: Buffer.from('not an image')}), undefined)
})

test('trash removes the file', async () => {
  const dir = tmp()
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'x')
  await serverPlatform({config: tmp(), media: dir, version: '1'}).trash(file)
  assert.equal(fs.existsSync(file), false)
})

test('the first start makes the media root the Keepfin folder, once', async () => {
  const config = tmp()
  const media = path.join(tmp(), 'media')
  await ensureMediaFolder({config, media})
  const first = await loadProfiles(config)
  assert.equal(first?.profiles.length, 1)
  assert.equal(first?.profiles[0].folder, media)
  await ensureMediaFolder({config, media})
  assert.equal((await loadProfiles(config))?.profiles[0].id, first?.profiles[0].id)
})
