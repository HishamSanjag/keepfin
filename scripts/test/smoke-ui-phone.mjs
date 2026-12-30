// The phone layout of the web page (Keepfin Server below 700 px wide): the bottom tabs, the mini player above them, a sheet for the
// person, Settings as a list and then a page, no sideways scrolling and 44 px touch targets on every main screen. The desktop app
// (no server flag) must keep its sidebar at any width.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {startServer, launch, openApp, noHorizontalOverflow} from './ui-fixtures/harness.mjs'

const shots = process.env.PHONE_SHOTS
if (shots) fs.mkdirSync(shots, {recursive: true})
const sizes = [
  {w: 360, h: 740},
  {w: 390, h: 844},
  {w: 430, h: 932},
]

const tab = (page, name) => page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name}).click()
const library = (page, kind) => page.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: kind, exact: true}).click()
const person = async (page) => page.getByRole('button', {name: /account menu/}).click()

/** Screens a person uses on a phone: name, how to reach it. */
const screens = [
  {name: 'downloads', setup: async () => {}},
  {name: 'home', setup: async (page) => tab(page, 'Home')},
  {name: 'search', setup: async (page) => tab(page, 'Search')},
  {name: 'library', setup: async (page) => tab(page, 'Library')},
  {name: 'library-spaces', setup: async (page) => (await tab(page, 'Library'), library(page, 'Spaces'))},
  {name: 'library-playlists', setup: async (page) => (await tab(page, 'Library'), library(page, 'Playlists'))},
  {
    name: 'space',
    setup: async (page) => {
      await tab(page, 'Library')
      await page.getByRole('button', {name: /^Music/}).first().click()
      await page.getByRole('list', {name: 'Songs'}).waitFor()
    },
  },
  {
    name: 'person-sheet',
    setup: async (page) => {
      await person(page)
      await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Sign out'}).waitFor()
    },
  },
  {
    name: 'settings-list',
    setup: async (page) => {
      await person(page)
      await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Settings'}).click()
      await page.getByRole('navigation', {name: 'Settings sections'}).waitFor()
    },
  },
  {
    name: 'settings-page',
    setup: async (page) => {
      await person(page)
      await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Settings'}).click()
      await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Appearance'}).click()
      await page.getByRole('button', {name: 'Back', exact: true}).waitFor()
    },
  },
  {
    name: 'account',
    setup: async (page) => {
      await person(page)
      await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Account', exact: true}).click()
      await page.getByRole('heading', {name: 'Account', level: 2}).waitFor()
    },
  },
  {
    name: 'people',
    setup: async (page) => {
      await person(page)
      await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Settings'}).click()
      await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'People'}).click()
      await page.getByRole('heading', {name: 'People', level: 2}).waitFor()
    },
  },
  {
    name: 'preview',
    setup: async (page) => {
      await page.locator('textarea').first().fill('https://www.youtube.com/watch?v=lofoten8k')
      await page.getByRole('radiogroup', {name: 'Video quality'}).waitFor()
    },
  },
  {
    name: 'mini-player',
    needs: 'player',
    setup: async (page) => {
      await tab(page, 'Library')
      await page.getByRole('button', {name: /^Music/}).first().click()
      await page.getByRole('list', {name: 'Songs'}).getByRole('listitem').first().dblclick()
      await page.getByRole('region', {name: 'Now playing'}).waitFor()
    },
  },
  {
    name: 'full-player',
    needs: 'player',
    setup: async (page) => {
      await tab(page, 'Library')
      await page.getByRole('button', {name: /^Music/}).first().click()
      await page.getByRole('list', {name: 'Songs'}).getByRole('listitem').first().dblclick()
      await page.getByRole('button', {name: /^Open the player/}).click()
      await page.getByRole('dialog', {name: 'Now playing'}).waitFor()
    },
  },
]

/** Visible interactive elements in the viewport that are smaller than a fingertip. */
async function smallTargets(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height || getComputedStyle(el).visibility === 'hidden') return false
      return rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth
    }
    const found = []
    const selector = 'button, [role=button], a[href], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [role=tab], [role=switch], [role=radio]'
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el) || el.closest('.sr-only, [aria-hidden=true], .skip-link')) continue
      const rect = el.getBoundingClientRect()
      // an element under another surface (a page behind a sheet) is not tapped
      const x = Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2))
      const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2))
      const top = document.elementFromPoint(x, y)
      if (!top || !(el === top || el.contains(top) || top.contains(el))) continue
      if (Math.min(rect.width, rect.height) < 43.5) found.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`)
    }
    return found
  })
}

const srv = await startServer()
const browser = await launch()
const failures = []
let checks = 0

async function run(label, options, task) {
  let page
  try {
    page = await openApp(browser, srv.url, {server: true, touch: true, deviceScaleFactor: 2, fake: {simulate: false, libraryScenario: 'v2'}, ...options})
    await task(page)
    assert.deepEqual(
      page.errors.filter((message) => !/404/.test(message)),
      [],
      `page errors: ${page.errors.join('; ')}`,
    )
    checks++
  } catch (error) {
    failures.push(`FAIL ${label}: ${String(error.message).replace(/\s+/g, ' ').slice(0, 700)}`)
  } finally {
    if (page) await page.context().close()
  }
}

for (const size of sizes) {
  for (const screen of screens) {
    await run(`${screen.name} ${size.w}px`, {width: size.w, height: size.h}, async (page) => {
      await screen.setup(page)
      await page.waitForTimeout(400)
      const overflow = await noHorizontalOverflow(page)
      assert.ok(overflow.ok, `horizontal overflow ${JSON.stringify(overflow)}`)
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
      assert.equal(widths[0], widths[1], `page scrollWidth ${widths[0]} vs innerWidth ${widths[1]}`)
      assert.equal(await page.locator('aside.rail').count(), 0, 'the phone has no sidebar')
      const tabs = await page.locator('nav.phone-tabs').boundingBox()
      assert.ok(tabs && tabs.y + tabs.height <= size.h + 1 && tabs.y > size.h - 120, `tab bar sits at the bottom: ${JSON.stringify(tabs)}`)
      const labels = await page.locator('nav.phone-tabs .phone-tab-label').allInnerTexts()
      assert.deepEqual(labels, ['Home', 'Search', 'Library', 'Downloads'])
      if (screen.needs === 'player') {
        const bar = await page.locator('.now-bar').boundingBox()
        if (screen.name === 'mini-player') assert.ok(bar && bar.y + bar.height <= tabs.y + 1 && bar.y + bar.height > tabs.y - 24, `mini player floats just above the tabs: ${JSON.stringify([bar, tabs])}`)
      }
      const small = await smallTargets(page)
      assert.deepEqual(small, [], `targets under 44 px: ${small.join('; ')}`)
      if (shots && size.w === 390) await page.screenshot({path: `${shots}/phone-${screen.name}.png`})
    })
  }
}

// Settings: the list first, a section as its own page, the back control and the browser's back button return to the list.
await run('settings flow', {width: 390, height: 844}, async (page) => {
  await person(page)
  await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Settings'}).click()
  await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Appearance'}).click()
  assert.equal(await page.locator('.settings-rail').isVisible(), false, 'a section page hides the list')
  await page.getByRole('button', {name: 'Back', exact: true}).click()
  assert.equal(await page.locator('.settings-panel').isVisible(), false, 'the back control returns to the list')
})

const visibleHeadings = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('h1, .phone-title')].filter((el) => {
      const rect = el.getBoundingClientRect()
      return rect.width > 2 && rect.height > 2 && getComputedStyle(el).display !== 'none'
    }).map((el) => el.textContent.trim()),
  )

// A detail page shows one title: the top bar's, with a back arrow; no breadcrumb and no second big heading.
await run('detail pages have one title', {width: 390, height: 844}, async (page) => {
  await tab(page, 'Library')
  await page.getByRole('button', {name: /^Music/}).first().click()
  await page.getByRole('list', {name: 'Songs'}).waitFor()
  assert.deepEqual(await visibleHeadings(page), ['Music'])
  assert.equal(await page.locator('.phone-top').getByRole('button', {name: 'Back'}).count(), 1)
  assert.equal(await page.locator('.page-crumbs').isVisible(), false)
  await page.locator('.phone-top').getByRole('button', {name: 'Back'}).click()
  assert.deepEqual(await visibleHeadings(page), ['Library'], 'a tab root keeps its large title')
  await person(page)
  await page.getByRole('dialog', {name: 'Account'}).getByRole('button', {name: 'Account', exact: true}).click()
  assert.deepEqual(await visibleHeadings(page), ['Account'])
})

// The space's tools: icon buttons in the top bar and a sheet with the View choices and Select.
await run('space tools sheet', {width: 390, height: 844}, async (page) => {
  await tab(page, 'Library')
  await page.getByRole('button', {name: /^Music/}).first().click()
  await page.getByRole('list', {name: 'Songs'}).waitFor()
  assert.equal(await page.getByRole('searchbox').count(), 0, 'the filter field waits behind its button')
  await page.locator('.phone-top').getByRole('button', {name: 'Search and filter'}).click()
  assert.equal(await page.getByRole('searchbox').isVisible(), true)
  await page.locator('.phone-top').getByRole('button', {name: 'Sort, view and more'}).click()
  const sheet = page.getByRole('dialog', {name: 'Sort, view and more'})
  await sheet.waitFor()
  // the View choices of the page: its order (works while locked), shapes and size behind Unlock
  assert.equal(await sheet.getByRole('combobox', {name: 'Sort'}).count(), 1, 'Sort in the sheet')
  assert.equal(await sheet.getByRole('group', {name: 'Show as'}).count(), 1, 'shapes in the sheet')
  assert.equal(await sheet.getByRole('radiogroup', {name: 'Size'}).count(), 1, 'Size in the sheet')
  assert.equal(await sheet.getByRole('button', {name: 'Unlock'}).count(), 1)
  assert.equal(await sheet.getByRole('button', {name: 'Select'}).count(), 1)
  await page.waitForTimeout(500) // the sheet's opening animation
  const small = await smallTargets(page)
  assert.deepEqual(small, [], `targets under 44 px: ${small.join('; ')}`)
})

// The link box: nothing sticks out of it, and the overlay buttons of cards have a 44 px hit area.
await run('link box and overlay buttons', {width: 360, height: 740}, async (page) => {
  const box = await page.locator('.capture-field').boundingBox()
  const inside = await page.evaluate(() => {
    const field = document.querySelector('.capture-field').getBoundingClientRect()
    return [...document.querySelectorAll('.capture-field *')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width && (r.left < field.left - 0.5 || r.right > field.right + 0.5 || r.top < field.top - 0.5 || r.bottom > field.bottom + 0.5)
    }).map((el) => el.className || el.tagName)
  })
  assert.deepEqual(inside, [], `sticking out of the link box ${JSON.stringify(box)}`)
  await tab(page, 'Library')
  await page.getByRole('group', {name: 'Show in Library'}).getByRole('button', {name: 'Playlists', exact: true}).click()
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll('.card-actions .icon-btn')].map((el) => {
      const r = el.getBoundingClientRect()
      return [Math.round(r.width), Math.round(r.height), Math.round(parseFloat(getComputedStyle(el, '::before').width))]
    }),
  )
  for (const [w, h, disc] of sizes) assert.ok(w >= 44 && h >= 44 && disc === 36, `overlay button ${w}x${h}, disc ${disc}`)
})

// The browser's back button steps back through the pages shown.
await run('browser back', {width: 390, height: 844}, async (page) => {
  await tab(page, 'Library')
  await tab(page, 'Search')
  await page.goBack()
  await page.getByRole('region', {name: /Library content/}).waitFor()
  assert.equal(await page.locator('nav.phone-tabs .selected').innerText(), 'Library')
})

// The person's sheet closes with a tap on the page behind it.
await run('person sheet', {width: 390, height: 844}, async (page) => {
  await person(page)
  const dialog = page.getByRole('dialog', {name: 'Account'})
  assert.equal(await dialog.getByText('Hisham').count(), 1)
  await page.mouse.click(195, 60)
  await dialog.waitFor({state: 'hidden'})
})

// The desktop layout is untouched: a server page wider than the breakpoint, and the desktop app at any width, keep the sidebar.
await run('wide server page keeps the sidebar', {width: 900, height: 700, touch: false}, async (page) => {
  assert.equal(await page.locator('nav.phone-tabs').count(), 0)
  assert.ok(await page.locator('aside.rail').count())
})
await run('desktop app at phone width keeps the sidebar', {width: 600, height: 800, touch: false, server: false}, async (page) => {
  assert.equal(await page.locator('nav.phone-tabs').count(), 0)
  assert.ok(await page.locator('aside.rail').count())
})

failures.sort()
await browser.close()
await srv.close()
console.log(failures.join('\n'))
console.log(failures.length ? `${failures.length} phone failures (${checks} passed)` : `all ${checks} phone checks passed`)
process.exit(failures.length ? 1 : 0)
