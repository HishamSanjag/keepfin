// The screens as a Mac shows them, and the same walk on Windows. Registered by smoke-ui-flows.mjs, so `npm run gui:ui-test` runs it.
// MAC_SHOTS=<folder> saves a screenshot of each place walked.
import {openSpace} from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const shots = process.env.MAC_SHOTS
if (shots) fs.mkdirSync(shots, {recursive: true})

/** Words no Mac screen may show. "Windows PC" alone is allowed: it names another device. */
const windowsOnly = /this PC|your PC|Recycle Bin|\bCtrl\b|File Explorer|taskbar|Windows(?! PC\b)/i
const macOnly = /this Mac|your Mac|⌘|Finder|macOS|Mac’s Trash|\bDock\b/

/** Everything a person can read or hear on the page: text, labels, tooltips and placeholders. */
const readable = (page) =>
  page.evaluate(() => {
    const out = [document.body.innerText]
    for (const element of document.querySelectorAll('[title], [aria-label], [placeholder]'))
      if (element.getClientRects().length) for (const name of ['title', 'aria-label', 'placeholder']) out.push(element.getAttribute(name))
    return out.filter(Boolean).join('\n')
  })

const settled = (page) => page.waitForTimeout(350)

/** Opens every folded part; the list shrinks as they open, so the first one is taken each time. */
async function unfold(folded) {
  for (let left = await folded.count(); left > 0; left--) await folded.first().click()
}

/** Walks Home, Downloads, Library, an item's menu, every Settings section and the whole guide; returns [place, words] pairs. */
async function walk(page) {
  const seen = []
  const note = async (place) => {
    await settled(page)
    seen.push([place, await readable(page)])
    if (shots) await page.screenshot({path: path.join(shots, `${seen.length}-${place.replace(/\W+/g, '-')}.png`)})
  }
  const main = page.getByRole('navigation', {name: 'Main navigation'})
  for (const name of ['Home', 'Downloads', 'Library', 'Music', 'Videos', 'Photos', 'Playlists']) {
    const link = main.getByRole('button', {name, exact: true})
    if (await link.count()) {
      await link.first().click()
      await note(name)
    }
  }
  const spaces = page.getByRole('navigation', {name: 'Your library'})
  await openSpace(page, 'Music')
  await note('Music')
  await page.locator('.song-row').first().click({button: 'right'})
  await page.getByRole('menu').first().waitFor()
  await note('item menu')
  await page.keyboard.press('Escape')

  await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
  const rail = page.getByRole('navigation', {name: 'Settings sections'})
  const sections = (await rail.getByRole('button').allTextContents()).map((text) => text.trim())
  assert.equal(sections.length, 10, 'every Settings section')
  for (const section of sections) {
    await rail.getByRole('button', {name: section}).click()
    await page.locator('.settings-title').filter({hasText: section}).waitFor()
    await settled(page)
    // open what is folded away
    await unfold(page.locator('.settings-panel button[aria-expanded="false"]:not([aria-haspopup])'))
    await note(`Settings ${section}`)
  }
  await rail.getByRole('button', {name: 'Help'}).click()
  await page.getByRole('searchbox', {name: 'Search features'}).waitFor()
  await unfold(page.locator('.guide-toggle[aria-expanded="false"]'))
  await note('guide')
  const search = page.getByRole('combobox', {name: 'Search settings'})
  await search.fill('music on')
  await note('Settings search')
  return seen
}

/** The lines of the walk that hold `pattern`, with where they were seen. */
const found = (seen, pattern) => seen.flatMap(([place, text]) => text.split('\n').filter((line) => pattern.test(line)).map((line) => `${place}: ${line.trim()}`))

export async function registerMacSuite({test}) {
  const scenarios = {
    plain: {libraryScenario: 'v2'},
    'devices off': {libraryScenario: 'v2', devices: 'off'},
    'with a server': {libraryScenario: 'v2', server: 'connected', copies: 'cloud'},
  }
  for (const [name, fake] of Object.entries(scenarios)) {
    await test(
      `mac: no Windows words anywhere (${name})`,
      async (page) => {
        const seen = await walk(page)
        assert.deepEqual(found(seen, windowsOnly), [])
        assert.ok(found(seen, macOnly).length > 0, 'the Mac words show')
      },
      {fake: {...fake, platform: 'darwin'}},
    )
    await test(
      `mac walk on Windows: the words are unchanged (${name})`,
      async (page) => {
        const seen = await walk(page)
        assert.deepEqual(found(seen, macOnly), [])
        const all = seen.map(([, text]) => text).join('\n')
        for (const words of ['this PC', 'Ctrl', 'Windows', 'Taskbar progress', 'Show in Windows Music', 'Windows notification settings']) assert.ok(all.includes(words), `still says ${words}`)
      },
      {fake},
    )
  }

  await test(
    'mac: the shortcuts answer to ⌘, not Ctrl, and Updates offers the download page',
    async (page) => {
      const title = page.locator('.settings-title')
      await page.keyboard.press('Control+,')
      assert.equal(await title.count(), 0, 'Ctrl is not the command key on a Mac')
      await page.keyboard.press('Meta+,')
      await title.waitFor()
      await page.keyboard.press('Meta+[')
      await title.waitFor({state: 'detached'})
      await page.keyboard.press('Meta+]')
      await title.waitFor()
      await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'About Keepfin'}).click()
      await page.getByText('drag it onto Applications').waitFor()
      await page.getByRole('button', {name: 'Check for updates'}).click()
      await page.waitForFunction(() => window.__calls.some((c) => c.op === 'updateCheck'))
      await page.getByRole('button', {name: 'Open the download page'}).click()
      await page.waitForFunction(() => window.__calls.some((c) => c.op === 'updateReleases'))
    },
    {fake: {libraryScenario: 'v2', platform: 'darwin'}},
  )

  await test(
    'mac: a new version is announced and leads to the download page',
    async (page) => {
      const dialog = page.getByRole('dialog', {name: /is available/})
      await dialog.waitFor({timeout: 6000})
      await dialog.getByText('drag Keepfin onto Applications').waitFor()
      await dialog.getByRole('button', {name: 'Open the download page'}).click()
      await page.waitForFunction(() => window.__calls.some((c) => c.op === 'updateReleases'))
      assert.equal(await page.evaluate(() => window.__calls.some((c) => c.op === 'updateDownload')), false)
    },
    {fake: {update: 'available', platform: 'darwin'}},
  )
}
