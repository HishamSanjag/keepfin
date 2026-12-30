import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {wordsFor} from '../shared/deviceWords'
import {startOverMessage} from '../shared/startOver'
import {startWords} from '../shared/core/start'
import {linkWordsView} from '../shared/core/places'
import {deliver, onAsked} from './asked'
import {commandCap, guideText, historyStep, isCommandKey, keysFor, shortcut, words} from './platformWords'
import {pagesFor} from './whatsNewPages'
import {platformName} from './settings/devices/devicesLogic'
import {isDriveRoot} from './setup/folderPlace'

test('only darwin gets a Mac’s words; everything else keeps the old ones', () => {
  for (const platform of [undefined, 'win32', 'linux']) {
    const w = wordsFor(platform)
    assert.deepEqual([w.mac, w.thisPc, w.ThisPc, w.bin, w.fileManager, w.system], [false, 'this PC', 'This PC', 'Recycle Bin', 'File Explorer', 'Windows'])
  }
  const mac = wordsFor('darwin')
  assert.deepEqual([mac.mac, mac.thisPc, mac.ThisPc, mac.bin, mac.fileManager, mac.system], [true, 'this Mac', 'This Mac', 'Mac’s Trash', 'Finder', 'macOS'])
  // with no bridge (the browser preview) the screens say what they always said
  assert.equal(words.thisPc, 'this PC')
})

test('the command key is ⌘ on a Mac and Ctrl elsewhere', () => {
  const ctrl = {ctrlKey: true, metaKey: false}
  const meta = {ctrlKey: false, metaKey: true}
  assert.deepEqual([isCommandKey(ctrl, false), isCommandKey(meta, false)], [true, true])
  assert.deepEqual([isCommandKey(ctrl, true), isCommandKey(meta, true)], [false, true])
  assert.deepEqual([commandCap(false), commandCap(true)], ['Ctrl', '⌘'])
  assert.equal(shortcut('K', {mac: false}), 'Ctrl+K')
  assert.equal(shortcut('K', {mac: true}), '⌘K')
  assert.equal(shortcut('K', {shift: true, alt: true, mac: false}), 'Ctrl+Alt+Shift+K')
  assert.equal(shortcut('K', {shift: true, alt: true, mac: true}), '⌥⇧⌘K')
})

test('back and forward are Alt+arrows, and ⌘[ ⌘] on a Mac', () => {
  const press = (key: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>>, mac: boolean) =>
    historyStep({key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held}, mac)
  assert.equal(press('ArrowLeft', {altKey: true}, false), -1)
  assert.equal(press('ArrowRight', {altKey: true}, false), 1)
  assert.equal(press('[', {metaKey: true}, false), undefined)
  assert.equal(press('ArrowLeft', {altKey: true, ctrlKey: true}, false), undefined)
  assert.equal(press('[', {metaKey: true}, true), -1)
  assert.equal(press(']', {metaKey: true}, true), 1)
  assert.equal(press('ArrowLeft', {altKey: true}, true), undefined)
})

test('every desktop line of the guide reads as a Mac’s', () => {
  const guide = JSON.parse(readFileSync(new URL('../../content/guide.json', import.meta.url), 'utf8'))
  const lines: string[] = [guide.intro]
  for (const section of guide.sections)
    for (const feature of section.features) {
      if (feature.platforms && !feature.platforms.includes('desktop')) continue
      lines.push(feature.title, feature.summary, ...(feature.desktopSteps || feature.steps || []), feature.notes?.desktop ?? '')
    }
  for (const line of lines) {
    assert.equal(guideText(line, false), line)
    assert.doesNotMatch(guideText(line, true), /(?<!Windows )\bPC\b|Recycle Bin|Ctrl|File Explorer|taskbar|Windows(?! PC\b)|Alt\+/)
  }
})

test('the shared words a Mac gets', () => {
  assert.match(startOverMessage({deleteFolder: false, folderDeleted: false, dataDeleted: true, problems: []}, wordsFor('darwin')).message, /this Mac kept/)
  assert.match(JSON.stringify(startWords(true)), /on your Mac and phone/)
  assert.match(JSON.stringify(startWords()), /on your PC and phone/)
  assert.equal(linkWordsView('connected', 'pc', 'this Mac').detail, 'Connected to the server on this Mac')
  assert.equal(linkWordsView('connected', 'pc', 'this PC').detail, 'Connected to the server on this PC')
})

test('a Mac is named as one among the devices', () => {
  assert.equal(platformName('macos'), 'Mac')
  assert.equal(platformName('windows'), 'Windows PC')
})

test('a disk under /Volumes is a drive', () => {
  assert.equal(isDriveRoot('/Volumes/Music'), true)
  assert.equal(isDriveRoot('/Volumes/Music/Keepfin'), false)
})

test('on the server’s page the keys follow the browser’s computer and the words stay', () => {
  assert.equal(keysFor(true, 'MacIntel', false), true)
  assert.equal(keysFor(true, 'Win32', false), false)
  assert.equal(keysFor(false, 'Win32', true), true)
  assert.equal(guideText('Press Ctrl+B on this PC.', false, true), 'Press ⌘B on this PC.')
})

test('a menu or notification click that comes before the screens listen is handed over', () => {
  const got: string[] = []
  deliver({type: 'menu', command: 'help'})
  deliver({type: 'menu', command: 'settings'})
  const stop = onAsked((event) => got.push(event.type === 'menu' ? event.command : event.tab))
  deliver({type: 'reveal', tab: 'Library'})
  stop()
  assert.deepEqual(got, ['settings', 'Library'])
})

test('a Mac’s What’s new pages have its words and no Windows picture', () => {
  const manifests = {'x/whats-new/1.0.0/pages.json': {pages: [{id: 'a', windows: {title: 'On this PC', text: 'Press Ctrl+B on your phone and PC.'}}]}}
  const images = {'x/whats-new/1.0.0/a-windows.png': 'picture'}
  assert.deepEqual(pagesFor('1.0.0', manifests, images, true), [{id: 'a', title: 'On this Mac', text: 'Press ⌘B on your phone and Mac.', image: undefined}])
  assert.equal(pagesFor('1.0.0', manifests, images)[0]!.image, 'picture')
})
