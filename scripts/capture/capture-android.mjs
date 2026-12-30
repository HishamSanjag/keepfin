// Takes the phone pictures of the README, the website and the What's new pages on a running emulator, with the same made-up library
// and drawn covers as the computer's pictures: node scripts/capture/capture-android.mjs <folder>
// ShowcaseScreenshotTest draws the pages; this script gives it the library, a calm status bar, and fetches the pictures.
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {chromium} from '@playwright/test'
import {artwork, showcase} from './showcase.mjs'

const out = path.resolve(process.argv[2] ?? 'build/android-shots')
fs.mkdirSync(out, {recursive: true})
const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk')
const adb = (...args) => {
  const run = spawnSync(path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'), args, {encoding: 'utf8'})
  if (run.status !== 0) throw new Error(`adb ${args[0]}: ${run.stderr || run.stdout}`)
  return run.stdout
}
const DEVICE = '/data/local/tmp/showcase'

const {items, playlists, coverOf} = showcase()
const browser = await chromium.launch()
const page = await browser.newPage({viewport: {width: 600, height: 600}})
const covers = {}
for (const id of new Set(items.map((item) => coverOf(item.id)))) {
  const svg = artwork(id)
  const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(svg)
  await page.setViewportSize({width: Number(w) * 1.5, height: Number(h) * 1.5})
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`)
  covers[id] = (await page.screenshot({type: 'jpeg', quality: 88})).toString('base64')
}
await browser.close()
const library = path.join(out, 'library.json')
fs.writeFileSync(library, JSON.stringify({now: Date.now(), items: items.map((item) => ({...item, cover: coverOf(item.id)})), playlists, covers}))

adb('shell', `rm -rf ${DEVICE} && mkdir -p ${DEVICE}`)
adb('push', library, `${DEVICE}/library.json`)
adb('shell', 'settings put global sysui_demo_allowed 1')
const demo = (...extras) => adb('shell', `am broadcast -a com.android.systemui.demo ${extras.join(' ')}`)
demo('-e command enter')
demo('-e command clock -e hhmm 1930')
demo('-e command battery -e level 100 -e plugged false')
demo('-e command network -e wifi show -e level 4 -e mobile hide')
demo('-e command notifications -e visible false')
try {
  const android = path.resolve('apps/android')
  const gradle = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')
  const args = [':app:connectedDebugAndroidTest', '-Pandroid.testInstrumentationRunnerArguments.class=app.keepfin.ui.ShowcaseScreenshotTest', '-Pandroid.testInstrumentationRunnerArguments.screenshots=true', '--console=plain', '-q']
  const run = spawnSync(`"${gradle}"`, args, {cwd: android, stdio: 'inherit', shell: true})
  process.exitCode = run.status ?? 1
  const names = adb('shell', `ls ${DEVICE}`).split(/\s+/).filter((name) => name.endsWith('.png'))
  for (const name of names) adb('pull', `${DEVICE}/${name}`, path.join(out, name))
  console.log(`${names.length} pictures in ${out}`)
} finally {
  demo('-e command exit')
  adb('shell', `rm -rf ${DEVICE}`)
  fs.rmSync(library, {force: true})
}
