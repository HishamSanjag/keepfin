// What the engine does differently on a Mac, each with the platform passed in so it runs anywhere.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {driveRoots} from './copiesHost/helpers.js'
import {foldCase, isVolumeRoot, volumeRoot} from './fsutil.js'
import {tailscaleProgram} from './net/tailscale.js'
import {defaultDeps, findBrowserSignIns, parseProfilesIni} from './signin/browsers.js'
import {detectCloudApp, normalizePath} from './store/keepfinFolder.js'

test('a Mac’s usual disk does not tell names apart by case', () => {
  assert.equal(foldCase('A.mp3', 'darwin'), 'a.mp3')
  assert.equal(foldCase('A.mp3', 'win32'), 'a.mp3')
  assert.equal(foldCase('A.mp3', 'linux'), 'A.mp3')
  assert.equal(normalizePath('/Users/Me/Keepfin/', 'darwin'), '/users/me/keepfin')
})

test('disks under /Volumes are whole drives', () => {
  assert.equal(volumeRoot('/Volumes/Big/Keepfin', 'darwin'), '/Volumes/Big')
  assert.equal(volumeRoot('/Users/me', 'darwin'), '/')
  assert.equal(volumeRoot('D:\\Keepfin', 'win32'), 'D:\\')
  assert.equal(isVolumeRoot('/Volumes/Big/', 'darwin'), true)
  assert.equal(isVolumeRoot('/', 'darwin'), true)
  assert.equal(isVolumeRoot('/Volumes/Big/Keepfin', 'darwin'), false)
  assert.equal(isVolumeRoot('D:\\', 'win32'), true)
  assert.equal(isVolumeRoot('D:\\Keepfin', 'win32'), false)
})

test('the drives of a Mac are the folders of /Volumes', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-volumes-'))
  t.after(() => fs.rm(dir, {recursive: true, force: true}))
  await fs.mkdir(path.join(dir, 'Big'))
  await fs.writeFile(path.join(dir, 'note'), '')
  assert.deepEqual(await driveRoots('darwin', dir), [path.join(dir, 'Big')])
  assert.deepEqual(await driveRoots('linux', dir), [])
})

test('the cloud apps’ folders of a Mac are recognised', async () => {
  const at = (target: string) => detectCloudApp(target, {platform: 'darwin', env: {HOME: '/Users/me'}})
  assert.equal(await at('/Users/me/Library/CloudStorage/OneDrive-Personal/Keepfin'), 'onedrive')
  assert.equal(await at('/Users/me/Library/CloudStorage/Dropbox/Keepfin'), 'dropbox')
  assert.equal(await at('/Users/me/Library/CloudStorage/GoogleDrive-me@example.com/My Drive/Keepfin'), 'google-drive')
  assert.equal(await at('/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Keepfin'), 'icloud')
  assert.equal(await at('/Users/me/Music/Keepfin'), null)
})

test('a Mac’s browsers are found under Application Support', async () => {
  const deps = defaultDeps('darwin', '/Users/me')
  const support = '/Users/me/Library/Application Support'
  assert.equal(deps.appData, support)
  const read: string[] = []
  const found = await findBrowserSignIns('instagram', {
    ...deps,
    fs: {
      ...deps.fs,
      readText: async (file) => (read.push(file), ''),
      isFile: async (file) => file === `${support}/Google/Chrome/Local State`,
    },
  })
  assert.deepEqual(read, [`${support}/Firefox/profiles.ini`])
  assert.deepEqual(found.locked, ['chrome'])
  assert.deepEqual(parseProfilesIni('[Profile0]\nName=default\nIsRelative=1\nPath=Profiles/a.default', `${support}/Firefox`), [{path: `${support}/Firefox/Profiles/a.default`, name: 'default'}])
})

test('the Tailscale program of a Mac is inside its app', () => {
  const app = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
  assert.equal(tailscaleProgram({}, 'darwin', () => true), app)
  assert.equal(tailscaleProgram({}, 'darwin', (file) => file === '/usr/local/bin/tailscale'), '/usr/local/bin/tailscale')
})
