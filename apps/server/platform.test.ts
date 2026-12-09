import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {openKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {StoreLibrary} from '../../packages/engine/store/persistence.js'
import {loadProfiles} from '../../packages/engine/store/profiles.js'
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

const scanning = async (config: string) => {
  const profiles = await loadProfiles(config)
  const profile = profiles!.profiles[0]
  const opened = await openKeepfinFolder(profile.folder)
  if (!opened.ok) throw new Error('folder')
  const library = new StoreLibrary({deviceDir: config, newId: randomUUID, now: Date.now})
  await library.open(opened.folder, profile.actorId)
  const spaces = (await library.persistence.reload()).spaces!
  await library.close()
  return {folder: opened.folder, actorId: profile.actorId, spaces: Object.fromEntries(spaces.map((space) => [space.id, !!space.scanFolder]))}
}

/** What the owner does in Settings: one space stops listing other files. */
async function turnOff(config: string, first: Awaited<ReturnType<typeof scanning>>, id: string) {
  const library = new StoreLibrary({deviceDir: config, newId: randomUUID, now: Date.now})
  await library.open(first.folder, first.actorId)
  const loaded = await library.persistence.reload()
  await library.persistence.save({items: [], collections: [], spaces: loaded.spaces!.map((space) => (space.id === id ? {...space, scanFolder: false} : space)), routes: loaded.routes})
  await library.close()
}

test('the default folder spaces list every file, once: a later "off" stays off', async () => {
  const config = tmp()
  const media = path.join(tmp(), 'media')
  await ensureMediaFolder({config, media})
  const first = await scanning(config)
  assert.deepEqual(first.spaces, {downloads: true, music: true, videos: true, photos: true, favorites: false})
  // the owner turns Music off; the next starts leave it
  await turnOff(config, first, 'music')
  await ensureMediaFolder({config, media})
  assert.equal((await scanning(config)).spaces.music, false)
})

test('a data folder made before this gets the setting once', async () => {
  const config = tmp()
  const media = path.join(tmp(), 'media')
  await ensureMediaFolder({config, media})
  const first = await scanning(config)
  await turnOff(config, first, 'videos')
  assert.equal((await scanning(config)).spaces.videos, false)
  fs.rmSync(path.join(config, 'server', 'list-every-file'))
  await ensureMediaFolder({config, media})
  assert.equal((await scanning(config)).spaces.videos, true)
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
