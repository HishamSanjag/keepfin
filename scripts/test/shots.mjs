// Pictures of the main pages with the test data, for looking at a change: node scripts/test/shots.mjs <folder> [names] [--theme light]
// [--width 1440] [--look '{"dark":"pine"}']. Nothing is checked here.
import fs from 'node:fs'
import path from 'node:path'
import {launch, openApp, startServer} from './ui-fixtures/harness.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const plain = args.filter((arg, index) => !arg.startsWith('--') && !(args[index - 1]?.startsWith('--') && args[index - 1] !== '--phone'))
const folder = path.resolve(plain[0] ?? 'build/shots')
const only = plain[1]?.split(',')
const theme = option('theme', 'dark')
const width = Number(option('width', 1440))
const height = Number(option('height', 900))
const look = option('look')
const scale = Number(option('scale', 100))
const phone = args.includes('--phone')
fs.mkdirSync(folder, {recursive: true})

const nav = (page, name) => page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name}).first().click()
const button = (page, name) => page.getByRole('button', {name}).first().click()
const search = (page, text) => page.getByRole('textbox', {name: /Search your library/}).fill(text)
/** Each page is the clicks that lead to it. */
const pages = {
  home: [(p) => nav(p, 'Home')],
  library: [(p) => nav(p, 'Library')],
  music: [(p) => nav(p, 'Music')],
  albums: [(p) => nav(p, 'Music'), (p) => p.getByRole('tab', {name: /Albums/}).click()],
  artists: [(p) => nav(p, 'Music'), (p) => p.getByRole('tab', {name: /Artists/}).click()],
  album: [(p) => nav(p, 'Music'), (p) => p.getByRole('tab', {name: /Albums/}).click(), (p) => p.locator('.vc-body .card-main', {hasText: 'Weather'}).click()],
  artist: [(p) => nav(p, 'Music'), (p) => p.getByRole('tab', {name: /Artists/}).click(), (p) => p.locator('.vc-body .card-main', {hasText: 'Overcast'}).click()],
  playlist: [(p) => p.getByRole('navigation', {name: 'Your library'}).getByRole('button', {name: 'Night drive'}).click()],
  space: [(p) => p.getByRole('navigation', {name: 'Your library'}).getByRole('button', {name: /^Downloads/}).click()],
  videos: [(p) => nav(p, 'Videos')],
  photos: [(p) => nav(p, 'Photos')],
  playlists: [(p) => nav(p, 'Playlists')],
  view: [(p) => nav(p, 'Music'), (p) => button(p, /^View of/), (p) => button(p, 'Unlock')],
  customize: [(p) => nav(p, 'Home'), (p) => button(p, 'Customize Home'), (p) => p.locator('.cz-name').nth(2).click()],
  search: [(p) => search(p, 'weather')],
  searchsongs: [(p) => search(p, 'a'), (p) => p.getByRole('group', {name: 'Filter results'}).getByRole('button', {name: 'Songs'}).click()],
  searchempty: [(p) => search(p, 'tide'), (p) => p.keyboard.press('Enter'), (p) => button(p, 'Clear search')],
  downloads: [(p) => nav(p, /^Downloads/)],
  settings: [(p) => p.getByRole('button', {name: 'Settings', exact: true}).click()],
  appearance: [(p) => p.getByRole('button', {name: 'Settings', exact: true}).click(), (p) => p.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Appearance'}).click()],
  // the phone's layout has no sidebar: the places are chips in the Library
  plib: [(p) => nav(p, 'Library')],
  psongs: [(p) => nav(p, 'Library'), (p) => p.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: 'Songs'}).click()],
  palbum: [(p) => nav(p, 'Library'), (p) => p.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: 'Albums'}).click(), (p) => p.locator('.vc-body .card-main', {hasText: 'Weather'}).click()],
  pvideos: [(p) => nav(p, 'Library'), (p) => p.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: 'Videos'}).click()],
  pview: [(p) => nav(p, 'Library'), (p) => p.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: 'Songs'}).click(), (p) => button(p, 'Sort, view and more')],
  psearch: [(p) => nav(p, 'Search'), (p) => search(p, 'weather')],
  playing: [(p) => nav(p, 'Music'), (p) => p.locator('.vc-body .row-main').nth(2).click({position: {x: 120, y: 20}}), (p) => button(p, 'Queue and Now playing')],
}

const server = await startServer()
const browser = await launch()
try {
  for (const name of only ?? Object.keys(pages)) {
    const page = await openApp(browser, server.url, {fake: {scenario: option('scenario', 'full')}, width: phone ? 390 : width, height: phone ? 844 : height, theme, scale, ...(phone && {server: true, touch: true, deviceScaleFactor: 2})})
    if (look) {
      await page.evaluate((value) => localStorage.setItem('keepfin-look', value), look)
      await page.reload()
      await page.locator('nav[aria-label="Main navigation"]').waitFor()
    }
    try {
      for (const step of pages[name]) await step(page)
      await page.waitForTimeout(700)
    } catch (error) {
      console.log(`${name}: ${String(error).split('\n')[0]}`)
    }
    await page.screenshot({path: path.join(folder, `${name}${theme === 'light' ? '-light' : ''}${phone ? '-phone' : width === 1440 ? '' : `-${width}`}.png`)})
    if (page.errors.length) console.log(`${name}: ${page.errors.slice(0, 3).join(' | ')}`)
    await page.context().close()
  }
} finally {
  await browser.close()
  await server.close()
}
