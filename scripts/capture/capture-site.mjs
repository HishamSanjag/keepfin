// Writes the desktop pictures of the README and the website (keepfin-website `npm run images`): the main pages, the player, the same
// Home in four looks, the server's page. Test data only, with drawn covers and a quiet track of full length.
// Usage: SITE_OUT=<dir> node scripts/capture/capture-site.mjs [scene...]   (default docs/screenshots; SITE_DPR=2 for twice the detail)
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {startServer, launch, openApp, openSpace, ROW} from '../test/ui-fixtures/harness.mjs'
import {artwork, showcase} from './showcase.mjs'
import {mediaDir} from '../test/ui-fixtures/media.mjs'

const out = process.env.SITE_OUT || 'docs/screenshots'
fs.mkdirSync(out, {recursive: true})

// Fixture songs are songSeconds plus a per-title offset (fake-bridge.js); Glass Harbour comes out at 4:01.
const SONG_SECONDS = 180
const GLASS_SECONDS = 241
const longTrack = path.join(mediaDir, `long-${GLASS_SECONDS}.mp3`)
if (!fs.existsSync(longTrack)) {
  const ffmpeg = createRequire(import.meta.url)('ffmpeg-static')
  const run = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=220:duration=${GLASS_SECONDS}`, '-af', 'volume=0.05', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '32k', longTrack])
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr}`)
}
const trackBytes = fs.readFileSync(longTrack)

// Sample lyrics written for these screenshots.
const lyricLines = [
  {time: 52, text: 'Lights on the water, slow and low'},
  {time: 58, text: 'Every boat remembers where to go'},
  {time: 64, text: 'Hold the line until the morning breaks'},
  {time: 70, text: 'Glass harbour, keep what the tide forsakes'},
  {time: 77, text: 'Fog on the window, salt in the air'},
  {time: 83, text: 'Every song I saved is waiting there'},
  {time: 89, text: 'Hold the line, hold the line'},
  {time: 95, text: 'Glass harbour, all of it is mine'},
  {time: 102, text: 'Turn the tide and bring it home'},
]
// The pictures go on the website, so the app shows the version being released.
const APP_VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version.replace(/-.*$/, '')
const V2 = {libraryScenario: 'v2', noMissing: true, simulate: false, lyricLines, songSeconds: SONG_SECONDS, appVersion: APP_VERSION}

const show = showcase()
const SHOW = {libraryScenario: 'v2', showcase: {items: show.items, playlists: show.playlists}, simulate: true, lyricLines, appVersion: APP_VERSION}
/** Songs of an album share the album's cover. */
const cover = (id) => artwork(show.coverOf(id))

const srv = await startServer()
const browser = await launch()

// A calm film made from a video's own artwork, so the player shows more than a test pattern.
const films = new Map()
async function film(id) {
  if (films.has(id)) return films.get(id)
  const still = path.join(mediaDir, `film-${id}.png`)
  const file = path.join(mediaDir, `film-${id}.mp4`)
  if (!fs.existsSync(file)) {
    const page = await browser.newPage({viewport: {width: 1920, height: 1080}})
    await page.setContent(`<style>body{margin:0}svg{width:1920px;height:1080px;display:block}</style>${cover(id)}`)
    await page.screenshot({path: still})
    await page.close()
    const ffmpeg = createRequire(import.meta.url)('ffmpeg-static')
    const run = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-loop', '1', '-framerate', '24', '-i', still, '-t', '30', '-vf', 'scale=1280:720,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', file], {encoding: 'utf8'})
    if (run.status !== 0) throw new Error(`film failed: ${run.stderr}`)
  }
  films.set(id, fs.readFileSync(file))
  return films.get(id)
}
const ranged = (route, body, type) => {
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
  if (!range) return route.fulfill({status: 200, contentType: type, headers: {'accept-ranges': 'bytes'}, body})
  const start = Number(range[1])
  const end = range[2] ? Number(range[2]) : body.length - 1
  return route.fulfill({status: 206, contentType: type, headers: {'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${body.length}`}, body: body.subarray(start, end + 1)})
}

const GB = 1024 ** 3
const people = [
  {id: 'p1', name: 'Alex', role: 'owner', permissions: {download: true, upload: true}, created: 0, primary: true, items: 1284, bytes: 212 * GB},
  {id: 'p2', name: 'Maya', role: 'person', permissions: {download: true, upload: true}, created: 0, items: 642, bytes: 58 * GB, storageLimit: 200 * GB},
  {id: 'p3', name: 'Sam', role: 'person', permissions: {download: true, upload: false}, created: 0, items: 310, bytes: 41 * GB, storageLimit: 100 * GB},
  {id: 'p4', name: 'Grandma', role: 'person', permissions: {download: false, upload: true}, created: 0, items: 96, bytes: 7 * GB},
]

async function open(theme, fake, {server = false, look, ...size} = {}) {
  const page = await openApp(browser, srv.url, {width: 1440, height: 900, ...size, scale: 90, theme, fake, server, deviceScaleFactor: Number(process.env.SITE_DPR || 1)})
  if (server) {
    await page.context().route('**/api/v1/me', (route) => route.fulfill({json: {person: people[0]}}))
    await page.context().route('**/api/v1/people', (route) => route.fulfill({json: {people}}))
  }
  await page.context().route(/\/__media\/art\//, (route) => {
    const id = decodeURIComponent(route.request().url().split('/__media/art/')[1].split(/[/?]/)[0])
    route.fulfill({status: 200, contentType: 'image/svg+xml', body: cover(id)})
  })
  await page.context().route(/\/__media\/item\/a-/, (route) => ranged(route, trackBytes, 'audio/mpeg'))
  await page.context().route(/\/__media\/item\/v-/, async (route) => ranged(route, await film(decodeURIComponent(route.request().url().split('/__media/item/')[1].split(/[/?]/)[0])), 'video/mp4'))
  if (look) await page.evaluate((value) => localStorage.setItem('keepfin-look', value), JSON.stringify({...look, mode: theme}))
  // Home greets by the hour; the pictures are of an evening
  await page.addInitScript(() => (Date.prototype.getHours = () => 19))
  // Routes apply to requests made from now on; reload so artwork already requested is replaced too.
  await page.reload()
  await page.getByRole('navigation', {name: 'Main navigation'}).waitFor({timeout: 30_000})
  return page
}
const nav = (page, name) => page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name}).first().click()
const audio = (page) => page.evaluate(() => window.__keepfinTest.audio().active.currentTime)
const playAt = async (page, title, seconds) => {
  await page.getByRole('button', {name: new RegExp('^' + title)}).first().click(ROW)
  const bar = page.getByRole('region', {name: 'Now playing'})
  await bar.waitFor()
  await page.waitForFunction(() => window.__keepfinTest.audio().active.duration > 200)
  await page.evaluate((t) => { window.__keepfinTest.audio().active.currentTime = t }, seconds)
  await page.waitForFunction((t) => window.__keepfinTest.audio().active.currentTime > t + 0.3, seconds)
  await bar.getByRole('button', {name: 'Pause'}).click()
  return audio(page)
}

/** The settings page from its title on, without the note that the test library waits for a decision. */
const fromTheTop = (page) =>
  page.evaluate(() => {
    document.querySelector('.settings-attention')?.remove()
    document.querySelector('.main').scrollTop = 0
  })
const toTop = (page) => page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
const scenes = {
  // Every song in a table, one of them playing.
  async 'desktop-music'(page) {
    await nav(page, 'Music')
    await playAt(page, 'Glass Harbour', 71)
    await toTop(page)
  },
  // Home, with what was played last and the mixes.
  async 'desktop-home'(page) {
    await nav(page, 'Music')
    await playAt(page, 'Glass Harbour', 71)
    await nav(page, 'Home')
    await page.getByRole('region', {name: 'Continue watching'}).first().waitFor()
  },
  // The Library: spaces, playlists, albums and artists.
  async 'desktop-library-home'(page) {
    await nav(page, 'Library')
    await page.getByRole('region', {name: 'Albums'}).waitFor()
  },
  // An album in the colour of its cover, with the queue beside it.
  async 'desktop-album'(page) {
    await nav(page, 'Music')
    await playAt(page, 'Glass Harbour', 71)
    await page.getByRole('tab', {name: /^Albums/}).click()
    await page.locator('.vc-body .card-main', {hasText: 'Weather Systems'}).click()
    await page.getByRole('button', {name: 'Queue and Now playing'}).click()
  },
  async 'desktop-videos'(page) {
    await nav(page, 'Videos')
  },
  // Home while it is arranged.
  async 'desktop-customize'(page) {
    await nav(page, 'Home')
    await page.getByRole('button', {name: 'Customize Home'}).click()
    await page.getByRole('complementary', {name: 'Customize Home'}).getByRole('button', {name: 'Continue watching', exact: true}).click()
  },
  // Looks, themes and accents.
  async 'desktop-appearance'(page) {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Appearance'}).click()
    await fromTheTop(page)
  },
  // A list's View menu, unlocked, over the songs.
  async 'desktop-view'(page) {
    await nav(page, 'Music')
    await page.getByRole('button', {name: 'View of Songs'}).click()
    await page.getByRole('button', {name: 'Unlock'}).click()
  },
  // Full player on the lyrics, paused mid-song so the current line is centred.
  async 'desktop-player-lyrics'(page) {
    await nav(page, 'Music')
    await playAt(page, 'Glass Harbour', 71)
    await page.getByRole('region', {name: 'Now playing'}).getByRole('button', {name: /Open the player/}).click()
    const full = page.getByRole('dialog', {name: 'Now playing'})
    await full.waitFor()
    await full.getByRole('tab', {name: 'Lyrics'}).click().catch(() => {})
    await full.getByRole('button', {name: lyricLines[3].text}).waitFor()
  },
  // Activity panel open with seeded entries.
  async 'desktop-activity'(page) {
    await page.locator('.act-bell').click()
    await page.getByRole('dialog', {name: 'Activity'}).waitFor()
  },
  // A playlist review with Keep in sync switched on, filtered so the whole card fits.
  async 'desktop-keep-in-sync'(page) {
    await page.locator('textarea').first().fill('https://www.youtube.com/playlist?list=PLfocus')
    await page.getByRole('list', {name: 'Collection entries'}).waitFor()
    await page.getByText('Select all', {exact: true}).click()
    const row = page.getByRole('region', {name: 'Keep in sync'})
    await row.getByRole('switch', {name: 'Keep in sync'}).click()
    await row.getByLabel('How often to check for new ones').waitFor()
    await page.getByPlaceholder(/^Filter \d+ entries/).fill('Velvet')
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('main, [role=main]').first().evaluate((el) => el.scrollTo?.(0, 0)).catch(() => {})
  },
}
Object.assign(scenes, {
  // A 4K video review: qualities with sizes.
  async 'desktop-review-video'(page) {
    await page.locator('textarea').first().fill('https://www.youtube.com/watch?v=lofoten8k')
    await page.getByRole('radiogroup', {name: 'Video quality'}).waitFor()
  },
  // A YouTube Music song: audio formats with the matched cover.
  async 'desktop-review-audio'(page) {
    await page.locator('textarea').first().fill('https://music.youtube.com/watch?v=tidal88')
    await page.getByRole('radiogroup', {name: 'Audio quality'}).waitFor()
  },
  // Downloads with a playlist kept together, expanded to show its songs.
  async 'desktop-downloads'(page) {
    await page.getByRole('button', {name: /^(Show|Hide) \d+ items? in Road Trip Mix/}).first().waitFor()
    const show = page.getByRole('button', {name: /^Show \d+ items? in Road Trip Mix/})
    if (await show.count()) await show.first().click() // a running playlist is already open
    await page.waitForTimeout(500)
    // Expanding scrolls the group into view; start from the top so the link box and filters show too.
    await toTop(page)
  },
})
const openVideo = async (page) => {
  await page.evaluate(() => localStorage.setItem('keepfin-video-autoplay', 'false'))
  await nav(page, 'Videos')
  await page.locator('.vc-body').getByRole('button', {name: /^Salt Flats/}).first().click()
  await page.getByRole('dialog', {name: /Playing Salt Flats/}).waitFor()
  await page.waitForFunction(() => document.querySelector('video.video-el').currentTime > 0.3)
}
Object.assign(scenes, {
  // Keepfin Server in a browser: the owner's library.
  async 'desktop-server'(page) {
    // the web page's menu entries are links, so each page can open in a new tab
    const menu = page.getByRole('navigation', {name: 'Main navigation'})
    await menu.getByRole('link', {name: 'Home'}).or(menu.getByRole('button', {name: 'Home'})).first().click()
    await page.getByRole('region', {name: 'Continue watching'}).first().waitFor()
  },
  // Keepfin Server: the people at home, what each may do and how much each holds.
  async 'desktop-server-people'(page) {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'People'}).click()
    await page.getByText('Grandma').first().waitFor()
    await fromTheTop(page)
  },
  // A song that is only on the server, with what can be done with it.
  async 'desktop-places'(page) {
    await openSpace(page, 'Music')
    const song = page.getByRole('button', {name: /^Far Song/})
    await song.waitFor()
    await page.getByText('On your server', {exact: true}).first().waitFor()
    await song.click({button: 'right'})
    await page.getByRole('menuitem', {name: /^Keep on this PC/}).waitFor()
  },
  // The video player with its list open.
  async 'desktop-video-list'(page) {
    await openVideo(page)
    await page.keyboard.press('v')
    await page.getByRole('complementary', {name: 'Video list'}).waitFor()
    await page.keyboard.press('k')
  },
  // A video playing on in the mini player while the library is browsed.
  async 'desktop-mini-player'(page) {
    await openVideo(page)
    await page.keyboard.press('Alt+ArrowLeft')
    await page.getByRole('region', {name: /^Mini player: Salt Flats/}).waitFor()
    await nav(page, 'Home')
    await page.getByRole('region', {name: 'Continue watching'}).first().waitFor()
  },
})
/** Home as four people could have it: a theme, an accent, the shape of things and one of the ready looks. */
const looks = {
  'desktop-look-plum': {arrange: 'Music first', look: {dark: 'dusk', light: 'cream', accent: 'violet', corners: 'round'}},
  'desktop-look-forest': {arrange: 'Standard', look: {dark: 'pine', light: 'mist', accent: 'teal'}},
  'desktop-look-cinema': {arrange: 'Video first', look: {dark: 'onyx', light: 'porcelain', accent: 'red', corners: 'sharp'}},
  'desktop-look-ember': {arrange: 'Compact', look: {dark: 'ember', light: 'cream', accent: 'orange', density: 'compact'}},
}
for (const [name, {arrange}] of Object.entries(looks))
  scenes[name] = async (page) => {
    await scenes['desktop-appearance'](page)
    await page.getByRole('radiogroup', {name: 'Look'}).getByRole('radio', {name: new RegExp(`^${arrange}`)}).click()
    await scenes['desktop-home'](page)
    // the notice about the look has nothing to do with this picture
    await page.locator('.toast').first().waitFor({state: 'detached', timeout: 15_000}).catch(() => {})
  }
/** The window's own buttons, which Windows draws over the top bar of the real app. */
const windowButtons = (page) =>
  page.evaluate(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text-2')
    const zoom = Number(document.documentElement.style.zoom || 1)
    const line = (d) => `<svg width="46" height="${52 * zoom}" viewBox="0 0 46 ${52 * zoom}" fill="none" stroke="${color}"><path transform="translate(18 ${26 * zoom - 5})" d="${d}"/></svg>`
    const box = document.createElement('div')
    box.style.cssText = `position:fixed;top:0;right:0;display:flex;z-index:99999;zoom:${1 / zoom}`
    box.innerHTML = line('M0 5.5h10') + line('M.5.5h9v9h-9z') + line('M0 0l10 10M10 0L0 10')
    document.body.append(box)
  })
const served = new Set(['desktop-server', 'desktop-server-people'])
const fakeFor = {
  ...Object.fromEntries(['music', 'home', 'library-home', 'album', 'videos', 'customize', 'appearance', 'view', 'player-lyrics', 'mini-player', 'video-list', 'server'].map((name) => [`desktop-${name}`, SHOW])),
  ...Object.fromEntries(Object.keys(looks).map((name) => [name, SHOW])),
  'desktop-places': {...V2, awayItem: true, awayServer: 'on', server: 'connected'},
  'desktop-activity': {scenario: 'groups', libraryScenario: 'v2', activity: 'seed', simulate: false, appVersion: APP_VERSION},
  'desktop-review-video': {libraryScenario: 'v2', simulate: true, appVersion: APP_VERSION},
  'desktop-review-audio': {libraryScenario: 'v2', simulate: true, appVersion: APP_VERSION},
  'desktop-downloads': {scenario: 'groups', libraryScenario: 'v2', simulate: true, appVersion: APP_VERSION},
}

const only = process.argv.slice(2)
for (const [name, scene] of Object.entries(scenes)) {
  if (only.length && !only.includes(name)) continue
  for (const theme of ['dark', 'light']) {
    const page = await open(theme, fakeFor[name] || V2, {server: served.has(name), look: looks[name]?.look})
    try {
      await scene(page)
    } catch (error) {
      process.exitCode = 1
      console.log(`FAIL ${name} ${theme}: ${error.message.split('\n')[0]}`)
      await page.context().close()
      continue
    }
    await page.waitForTimeout(1200)
    if (!served.has(name)) await windowButtons(page)
    await page.screenshot({path: `${out}/${name}-${theme}.png`})
    await page.context().close()
  }
  console.log('captured', name)
}
await browser.close()
await srv.close()
console.log('site screenshots written to', out)
