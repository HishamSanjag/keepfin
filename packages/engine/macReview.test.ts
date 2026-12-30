// What a review of the Mac work found, each with the platform passed in so it runs anywhere.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test, {type TestContext} from 'node:test'
import {skippedFile} from './copies/inventory.js'
import {foldCase} from './fsutil.js'
import {expandPaths, portableRel, recordRel} from './library/files.js'
import {walkMedia} from './library/parts/walk.js'
import {sidecarsFrom} from './library/tags.js'
import {parseAnnouncement} from './net/scan.js'
import {cleanRecord} from './server/serverHistory.js'
import {moveProblem, runMove} from './store/folderMove.js'
import {createFirstProfile} from './store/profiles.js'
import {relativeBelow} from './store/device.js'
import {inspectFolderChoice, noAccessMessage, openKeepfinFolder} from './store/keepfinFolder.js'
import {wirePlatform} from './words.js'

async function folder(t: TestContext, ...files: string[]) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kf-mac-'))
  t.after(() => fs.rm(dir, {recursive: true, force: true}))
  for (const file of files) await fs.writeFile(path.join(dir, file), 'x')
  return dir
}

test('the ._ files a Mac leaves on other disks are never part of a library', async (t) => {
  assert.equal(skippedFile('._Song.mp3'), true)
  assert.equal(skippedFile('Song.mp3'), false)
  const dir = await folder(t, 'Song.mp3', '._Song.mp3')
  const song = path.join(dir, 'Song.mp3')
  assert.deepEqual(await walkMedia(dir), [song])
  assert.deepEqual((await expandPaths([dir])).sources.map((source) => source.file), [song])
})

test('a decomposed name is the same name on a Mac only', () => {
  const [composed, decomposed] = ['Café.mp3'.normalize('NFC'), 'Café.mp3'.normalize('NFD')]
  assert.equal(foldCase(decomposed, 'darwin'), foldCase(composed, 'darwin'))
  assert.notEqual(foldCase(decomposed, 'win32'), foldCase(composed, 'win32'))
  const lyrics = composed.replace('.mp3', '.lrc').normalize('NFD')
  const subtitle = composed.replace('.mp3', '.en.vtt').normalize('NFD')
  const found = sidecarsFrom(path.join('m', composed), [lyrics, subtitle], 'darwin')
  assert.equal(found.lrc, path.join('m', lyrics), 'the real name is kept')
  assert.deepEqual(found.subtitles.map((item) => item.label), ['en'])
  assert.equal(sidecarsFrom(path.join('m', composed), [lyrics], 'win32').lrc, undefined)
})

test('what is below a folder keeps its own spelling', () => {
  assert.equal(relativeBelow(path.join(os.tmpdir(), 'K'), path.join(os.tmpdir(), 'K', 'Music', 'A.mp3')), 'Music/A.mp3')
})

test('a trash record crosses between Windows and a Mac', () => {
  assert.equal(portableRel('Music\\Old\\a.mp3', '\\'), 'Music/Old/a.mp3')
  assert.equal(portableRel('Music/a\\b.mp3', '/'), 'Music/a\\b.mp3')
  assert.equal(recordRel('Music\\a.mp3', 'D:\\Keepfin\\Music\\a.mp3', '/'), 'Music/a.mp3')
  assert.equal(recordRel('Music\\a.mp3', '\\\\nas\\share\\Music\\a.mp3', '/'), 'Music/a.mp3')
  assert.equal(recordRel('Music/a\\b.mp3', '/Users/me/Keepfin/Music/a\\b.mp3', '/'), 'Music/a\\b.mp3')
  assert.equal(recordRel('Music/a.mp3', '/Users/me/Keepfin/Music/a.mp3', '\\'), 'Music/a.mp3')
})

test('a folder macOS will not open is not called damaged', async (t) => {
  const dir = await folder(t)
  const refused = () => Promise.reject(Object.assign(new Error('refused'), {code: 'EPERM'}))
  assert.deepEqual(await openKeepfinFolder(dir, {stat: refused}), {ok: false, reason: 'no-access'})
  assert.deepEqual(await openKeepfinFolder(dir, {read: refused}), {ok: false, reason: 'no-access'})
  assert.equal(noAccessMessage('darwin'), 'macOS did not let Keepfin open this folder. Allow it in System Settings › Privacy & Security › Files and Folders, then try again.')
  assert.equal(noAccessMessage('win32'), 'Keepfin is not allowed to open this folder. Check its permissions, then try again.')
})

test('a folder with only .DS_Store is empty', async (t) => {
  const dir = await folder(t, '.DS_Store')
  assert.equal((await inspectFolderChoice(dir)).empty, true)
  assert.equal(await moveProblem(path.join(os.tmpdir(), 'kf-mac-elsewhere'), dir), undefined)
})

test('a move into a folder that only has .DS_Store renames, it does not copy', async (t) => {
  const dir = await folder(t)
  const [from, to] = [path.join(dir, 'from'), path.join(dir, 'to')]
  await fs.mkdir(path.join(from, '.keepfin'), {recursive: true})
  await fs.mkdir(to)
  await fs.writeFile(path.join(to, '.DS_Store'), 'x')
  await createFirstProfile(dir, {id: 'p', name: 'Me', color: '#000', folder: from, libraryId: 'l', actorId: 'a', now: 'now'})
  const trashed: string[] = []
  await runMove({from, to}, {deviceDir: dir, profileId: 'p', push: () => {}, trash: async (target) => void trashed.push(target)})
  assert.deepEqual(trashed, [], 'nothing was copied and then thrown away')
  assert.ok(await fs.stat(path.join(to, '.keepfin')))
})

test('a Mac says it is one, and is understood', () => {
  assert.equal(wirePlatform('darwin'), 'macos')
  assert.equal(wirePlatform('win32'), 'windows')
  assert.equal(wirePlatform('linux'), 'windows')
  assert.equal(parseAnnouncement({v: 1, id: '0123456789abcdef', n: 'Studio', p: 'macos'})?.platform, 'macos')
  const record = {id: 'a', url: 'https://example.com/a', title: 'a', label: 'MP3', state: 'completed', where: 'device', ranOn: 'Studio', platform: 'macos', startedAt: 1, finishedAt: 2}
  assert.equal(cleanRecord(record)?.platform, 'macos')
})

test('server mode never says "this PC" in words people read', async () => {
  const source = await fs.readFile(new URL('./server/serverMode.ts', import.meta.url), 'utf8')
  const spoken = source.split('\n').filter((line) => !/log(\?\.)?\(|^\s*(\/\/|\/?\*)/.test(line) && /['`][^'`]*\b[Tt]his PC\b/.test(line))
  assert.deepEqual(spoken, [])
})
