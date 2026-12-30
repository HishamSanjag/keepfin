// Arranging pages (Customize), listing them (View), and the ways around the app that go with them: Back and Forward, the one lit sidebar
// row, the strip beside long lists and Search. Registered by smoke-ui-flows.mjs. The synthetic library only supplies things to arrange.
import assert from 'node:assert/strict'

export async function registerCustomizeSuite({test}) {
  const saved = (page, key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? 'null'), key)
  const places = (page) => page.getByRole('navigation', {name: 'Main navigation'})
  const goTo = (page, name) => places(page).getByRole('button', {name, exact: name !== 'Downloads'}).click()
  const panel = (page) => page.getByRole('complementary', {name: 'Customize Home'})
  const ids = async (page, name = 'home') => (await saved(page, `keepfin-page:${name}`))?.sections.map((s) => s.id)
  const section = async (page, id) => (await saved(page, 'keepfin-page:home')).sections.find((s) => s.id === id)
  /** The sections of Home as the panel lists them. */
  const listed = (page) => panel(page).locator('.cz-row').evaluateAll((rows) => rows.map((row) => row.dataset.section))
  const customize = async (page) => {
    await goTo(page, 'Home')
    await page.getByRole('button', {name: 'Customize Home'}).click()
    await panel(page).waitFor()
  }
  const region = (page, name) => page.locator('#main').getByRole('region', {name, exact: true})

  await test('Customize: Home is locked until asked; nothing on it can be moved or hidden', async (page) => {
    await goTo(page, 'Home')
    await page.getByRole('button', {name: 'Customize Home'}).waitFor()
    await page.locator('.locked-mark', {hasText: 'Locked'}).waitFor()
    assert.equal(await panel(page).count(), 0)
    assert.equal(await page.locator('.edit-slot').count(), 0, 'no section has a bar to drag while locked')
    assert.equal(await page.locator('#main').getByRole('button', {name: /^(Move|Hide) /}).count(), 0)
    assert.equal((await saved(page, 'keepfin-page:home'))?.locked ?? true, true)
  })

  await test('Customize: unlock, move by keyboard and by drag, hide, shape and size, undo, redo, reset; Done locks', async (page) => {
    await customize(page)
    assert.equal((await saved(page, 'keepfin-page:home')).locked, false)
    assert.equal(await panel(page).getByRole('button', {name: 'Undo'}).isDisabled(), true)
    assert.equal(await panel(page).getByRole('button', {name: 'Reset Home'}).isDisabled(), true)
    const start = await listed(page)

    // arrow keys, with the focus staying on the handle
    const handle = panel(page).getByRole('button', {name: 'Move New videos'})
    await handle.focus()
    await page.keyboard.press('ArrowUp')
    await page.waitForFunction((at) => [...document.querySelectorAll('.cz-row')].findIndex((r) => r.dataset.section === 'added-videos') === at, start.indexOf('added-videos') - 1)
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Move New videos')
    assert.deepEqual(await ids(page), await listed(page), 'what the panel shows is what is saved')

    // drag a row of the panel above the first one
    await panel(page).locator('.cz-row[data-section="added-videos"] .cz-row-head').dragTo(panel(page).locator('.cz-row').first(), {targetPosition: {x: 60, y: 3}})
    await page.waitForFunction(() => document.querySelector('.cz-row')?.dataset.section === 'added-videos')
    assert.equal((await ids(page))[0], 'added-videos')

    // drag a section of the page itself by its bar (the second one, so that both ends are on screen)
    const slots = page.locator('.edit-slot')
    const second = await slots.nth(1).getAttribute('data-slot')
    await slots.nth(1).locator('.edit-slot-bar').dragTo(slots.first(), {targetPosition: {x: 100, y: 3}})
    await page.waitForFunction((want) => document.querySelector('.edit-slot')?.getAttribute('data-slot') === want, second)
    assert.equal((await ids(page))[0], second)

    // hide with the eye; the page shows it at once
    await panel(page).getByRole('button', {name: 'Hide Made from your listening'}).click()
    await panel(page).getByRole('button', {name: 'Show Made from your listening', exact: true}).waitFor()
    assert.equal((await section(page, 'mixes')).visible, false)
    assert.equal(await page.locator('.edit-slot[data-slot="mixes"].is-hidden').count(), 1)

    // shape and size behind the name
    const name = panel(page).getByRole('button', {name: 'New videos', exact: true})
    await name.click()
    assert.equal(await name.getAttribute('aria-expanded'), 'true')
    await panel(page).getByRole('group', {name: 'New videos, show as'}).getByRole('button', {name: 'Grid'}).click()
    await panel(page).getByRole('radiogroup', {name: 'New videos, size'}).getByRole('radio', {name: 'L', exact: true}).click()
    assert.deepEqual([(await section(page, 'added-videos')).style, (await section(page, 'added-videos')).size], ['grid', 'l'])

    await panel(page).getByRole('button', {name: 'Undo'}).click()
    assert.equal((await section(page, 'added-videos')).size, 'm')
    await panel(page).getByRole('button', {name: 'Redo'}).click()
    assert.equal((await section(page, 'added-videos')).size, 'l')

    await panel(page).getByRole('button', {name: 'Reset Home'}).click()
    await page.waitForFunction((want) => [...document.querySelectorAll('.cz-row')].map((r) => r.dataset.section).join() === want, start.join())
    assert.equal((await section(page, 'mixes')).visible, true)

    // a last change, then Done: it stays and the page is locked
    await panel(page).getByRole('button', {name: 'Hide Made from your listening'}).click()
    await panel(page).getByRole('button', {name: 'Done'}).click()
    await panel(page).waitFor({state: 'detached'})
    assert.equal((await saved(page, 'keepfin-page:home')).locked, true)
    assert.equal(await region(page, 'Made from your listening').count(), 0, 'a hidden section is gone from the page')
    assert.equal(await page.locator('.edit-slot').count(), 0)
  })

  await test('Customize: an own playlist becomes a section and can be taken off again', async (page) => {
    await customize(page)
    await panel(page).getByRole('button', {name: 'Add a section'}).click()
    await panel(page).getByRole('region', {name: 'Add a section'}).getByRole('button', {name: /^Night drive/}).click()
    await page.waitForFunction(() => document.querySelector('.cz-row')?.dataset.section === 'playlist:pl-night')
    await panel(page).getByRole('button', {name: 'Done'}).click()
    await region(page, 'Night drive').waitFor()
    await page.getByRole('button', {name: 'Customize Home'}).click()
    await panel(page).getByRole('button', {name: 'Take Night drive off this page'}).click()
    await panel(page).getByRole('button', {name: 'Done'}).click()
    assert.equal(await region(page, 'Night drive').count(), 0)
    assert.ok(!(await ids(page)).includes('playlist:pl-night'))
  })

  await test('Customize: Esc locks, and so does leaving the page', async (page) => {
    await customize(page)
    await page.keyboard.press('Escape')
    await panel(page).waitFor({state: 'detached'})
    assert.equal((await saved(page, 'keepfin-page:home')).locked, true)
    await page.getByRole('button', {name: 'Customize Home'}).click()
    await panel(page).waitFor()
    await goTo(page, 'Downloads')
    await panel(page).waitFor({state: 'detached'})
    assert.equal((await saved(page, 'keepfin-page:home')).locked, true)
  })

  await test('Customize: the arrangement is still there after a reload', async (page) => {
    await customize(page)
    await panel(page).getByRole('button', {name: 'Hide Made from your listening'}).click()
    await panel(page).getByRole('button', {name: 'Move New videos'}).focus()
    await page.keyboard.press('ArrowUp')
    const order = await ids(page)
    await panel(page).getByRole('button', {name: 'Done'}).click()
    await page.reload()
    await places(page).waitFor()
    await customize(page)
    assert.deepEqual(await listed(page), order)
    await panel(page).getByRole('button', {name: 'Show Made from your listening', exact: true}).waitFor()
  })

  await test('Customize: the Library page has its own panel', async (page) => {
    await goTo(page, 'Library')
    await page.getByRole('button', {name: 'Customize Library'}).click()
    const lib = page.getByRole('complementary', {name: 'Customize Library'})
    await lib.getByRole('button', {name: 'Hide Artists'}).click()
    await lib.getByRole('button', {name: 'Done'}).click()
    assert.equal(await region(page, 'Artists').count(), 0)
    assert.equal((await saved(page, 'keepfin-page:library')).sections.find((s) => s.id === 'artists').visible, false)
  })

  await test('Card size: Ctrl+= makes cards bigger and says so', async (page) => {
    await goTo(page, 'Home')
    await page.keyboard.press('Control+=')
    await page.getByText('Card size 105%').waitFor()
    assert.equal((await saved(page, 'keepfin-card-prefs')).scale, 1.05)
  })

  const openView = async (page, name) => {
    await page.getByRole('button', {name: `View of ${name}`}).click()
    return page.getByRole('dialog', {name: `View of ${name}`})
  }
  const heads = (page) => page.locator('.table-head button').allTextContents()

  await test('View: sorting works while locked, the rest waits for Unlock; columns on, off and moved; Reset', async (page) => {
    await goTo(page, 'Music')
    await page.locator('.table-head').waitFor()
    const view = await openView(page, 'Songs')
    await view.getByText('Locked, so nothing changes by accident').waitFor()
    for (const name of ['Grid', 'List', 'Compact', 'Table']) assert.equal(await view.getByRole('button', {name, exact: true}).isDisabled(), true, `${name} is off while locked`)
    assert.equal(await view.getByRole('radio', {name: 'L', exact: true}).isDisabled(), true)
    assert.equal(await view.getByRole('checkbox', {name: 'Artist'}).isDisabled(), true)
    assert.equal(await view.getByRole('button', {name: 'Reset this page'}).isDisabled(), true)

    await view.getByRole('combobox', {name: 'Sort'}).selectOption('artist')
    await view.getByRole('button', {name: 'Reverse the order'}).click()
    let list = (await saved(page, 'keepfin-page:songs'))
    assert.deepEqual([list.locked, list.list.sort, list.list.reverse], [true, 'artist', true])

    await view.getByRole('button', {name: 'Unlock'}).click()
    await view.getByRole('checkbox', {name: 'Artist'}).check()
    await view.getByRole('checkbox', {name: 'Plays'}).uncheck()
    await view.getByRole('button', {name: 'Move Artist right'}).click()
    list = (await saved(page, 'keepfin-page:songs')).list
    assert.ok(list.columns.includes('artist') && !list.columns.includes('plays'), JSON.stringify(list.columns))
    assert.equal(list.columns.indexOf('artist'), 1, 'Artist moved one place right: ' + list.columns)
    const shown = (await heads(page)).join(' | ')
    assert.match(shown, /Artist/)
    assert.doesNotMatch(shown, /Plays/)

    await view.getByRole('button', {name: 'List', exact: true}).click()
    assert.equal(await view.getByRole('button', {name: 'List', exact: true}).getAttribute('aria-pressed'), 'true')
    await page.locator('.list-host[data-style="list"]').waitFor()
    await view.getByRole('button', {name: 'Reset this page'}).click()
    await page.locator('.list-host[data-style="table"]').waitFor()
    await view.getByRole('button', {name: 'Lock', exact: true}).focus()
    await page.keyboard.press('Escape')
    await view.waitFor({state: 'detached'})
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'View of Songs')
  })

  await test('View: Escape still closes the menu after Reset this page', async (page) => {
    await goTo(page, 'Music')
    const view = await openView(page, 'Songs')
    await view.getByRole('button', {name: 'Unlock'}).click()
    await view.getByRole('button', {name: 'List', exact: true}).click()
    await view.getByRole('button', {name: 'Reset this page'}).click()
    await page.locator('.list-host[data-style="table"]').waitFor()
    await page.keyboard.press('Escape')
    await view.waitFor({state: 'detached', timeout: 2000})
  })

  await test('View: choices are kept after a reload, and read once from the old keys', async (page) => {
    await page.evaluate(() => {
      localStorage.clear()
      localStorage.setItem('keepfin-lib-view:albums', JSON.stringify('list'))
      localStorage.setItem('keepfin-lib-sort:albums', JSON.stringify('year'))
    })
    await page.reload()
    await places(page).waitFor()
    await goTo(page, 'Music')
    await page.getByRole('tab', {name: 'Albums'}).or(page.getByRole('radio', {name: 'Albums'})).first().click()
    const view = await openView(page, 'Albums')
    assert.equal(await view.getByRole('button', {name: 'List', exact: true}).getAttribute('aria-pressed'), 'true')
    assert.equal(await view.getByRole('combobox', {name: 'Sort'}).inputValue(), 'year')
  })

  await test('Appearance: a look code carries the pages to a reset app and back', async (page) => {
    await goTo(page, 'Music')
    const view = await openView(page, 'Songs')
    await view.getByRole('button', {name: 'Unlock'}).click()
    await view.getByRole('button', {name: 'Compact', exact: true}).click()
    await page.keyboard.press('Escape')
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('button', {name: /^Appearance/}).first().click()
    await page.getByRole('button', {name: 'Copy look code'}).click()
    await page.getByText('Look code copied').waitFor()
    const code = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(code.length > 20, 'a code was copied')

    const pages = page.getByRole('region', {name: 'Pages', exact: true})
    await pages.getByRole('button', {name: 'Reset all pages'}).click()
    await pages.getByRole('button', {name: 'Reset', exact: true}).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('keepfin-page:songs')).list.style === 'table')

    await page.getByRole('textbox', {name: 'Paste a look code'}).fill('nonsense')
    await page.getByRole('button', {name: 'Use it'}).click()
    await page.getByText(/not a look code Keepfin can read/).waitFor()
    await page.getByRole('textbox', {name: 'Paste a look code'}).fill(code)
    await page.getByRole('button', {name: 'Use it'}).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('keepfin-page:songs')).list.style === 'compact')
  })

  await test('Back and Forward: greyed at the ends, walk the pages visited, and put the scroll back', async (page) => {
    const back = page.getByRole('group', {name: 'Pages you visited'}).getByRole('button', {name: 'Back'})
    const forward = page.getByRole('group', {name: 'Pages you visited'}).getByRole('button', {name: 'Forward'})
    const h1 = () => page.locator('#main h1:visible').first().textContent()
    assert.equal(await back.isDisabled(), true)
    assert.equal(await forward.isDisabled(), true)
    await goTo(page, 'Music')
    await page.locator('.list-host .vc-scroll').first().waitFor()
    await page.locator('.list-host .vc-scroll').first().evaluate((el) => (el.scrollTop = 600))
    await page.waitForTimeout(100)
    await goTo(page, 'Home')
    assert.equal(await forward.isDisabled(), true)
    await back.click()
    await page.waitForFunction(() => Math.abs((document.querySelector('.list-host .vc-scroll')?.scrollTop ?? 0) - 600) < 3)
    assert.equal(await h1(), 'Music')
    assert.equal(await forward.isDisabled(), false)
    await forward.click()
    await page.getByRole('region', {name: 'Home'}).waitFor()
    assert.equal(await forward.isDisabled(), true)
  }, {fake: {libraryScenario: 'stress', bulkSongs: 120}})

  await test('sidebar: each place lights exactly one row', async (page) => {
    const lit = () => page.locator('aside.rail [aria-current="page"]').allTextContents()
    for (const name of ['Home', 'Library', 'Music', 'Videos', 'Photos', 'Playlists', 'Downloads']) {
      await goTo(page, name)
      const now = await lit()
      assert.equal(now.length, 1, `${name}: ${now.length} rows lit (${now.join(', ')})`)
      assert.match(now[0], new RegExp(`^${name}`))
    }
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    assert.equal((await lit()).length, 1)
    // a space and a playlist have rows of their own, so no place is lit for them
    await page.locator('aside.rail').getByRole('button', {name: /^Night drive/}).first().click()
    assert.match((await lit()).join(), /^Night drive/)
    assert.equal((await lit()).length, 1)
    // search is no place: no place stays lit
    await page.getByRole('textbox', {name: 'Search your library, or paste a link'}).fill('tidal')
    assert.deepEqual(await lit(), [])
  })

  await test('Jump strip: a long list by name can be crossed by letter, with the pointer and the arrows', async (page) => {
    await goTo(page, 'Music')
    const strip = page.getByRole('slider', {name: 'Jump in the list'})
    await strip.waitFor()
    const list = page.locator('.list-host .vc-scroll').first()
    const first = await strip.getAttribute('aria-valuetext')
    await strip.focus()
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction((was) => document.querySelector('[role=slider][aria-label="Jump in the list"]')?.getAttribute('aria-valuetext') !== was, first)
    const box = await strip.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3)
    await page.waitForFunction(() => {
      const el = document.querySelector('.list-host .vc-scroll')
      return el.scrollTop > (el.scrollHeight - el.clientHeight) * 0.7
    })
    await page.waitForFunction(() => {
      const el = document.querySelector('[role=slider][aria-label="Jump in the list"]')
      return Number(el.getAttribute('aria-valuenow')) > Number(el.getAttribute('aria-valuemax')) / 2
    })
    await page.mouse.click(box.x + box.width / 2, box.y + 3)
    await page.waitForFunction(() => document.querySelector('.list-host .vc-scroll').scrollTop < 200)
    assert.ok(await list.isVisible())
  }, {fake: {libraryScenario: 'stress', bulkSongs: 80}})

  await test('Songs: 20,000 songs open and scroll without a long task over 200 ms', async (page) => {
    await places(page).waitFor()
    await page.waitForTimeout(1500)
    await page.evaluate(() => {
      window.__long = []
      new PerformanceObserver((list) => window.__long.push(...list.getEntries().map((e) => Math.round(e.duration)))).observe({type: 'longtask'})
    })
    const started = Date.now()
    await goTo(page, 'Music')
    await page.locator('.list-host .song-row').first().waitFor()
    const opened = Date.now() - started
    await page.waitForTimeout(300)
    const open = await page.evaluate(() => window.__long.splice(0))
    const rows = await page.locator('.list-host .vc-scroll').first().evaluate(async (el) => {
      const end = el.scrollHeight
      for (let i = 1; i <= 60; i++) {
        el.scrollTop = i <= 40 ? i * 400 : ((i - 40) / 20) * end
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }
      return el.querySelectorAll('.song-row').length
    })
    const scroll = await page.evaluate(() => window.__long.splice(0))
    console.log(`measure 20,000 songs: opened in ${opened} ms; long tasks opening ${JSON.stringify(open)}, scrolling ${JSON.stringify(scroll)}; ${rows} rows in the page`)
    assert.ok(rows < 120, `the list is virtual (${rows} rows)`)
    assert.ok(Math.max(0, ...open) <= 200, `opening: ${open}`)
    assert.ok(Math.max(0, ...scroll) <= 200, `scrolling: ${scroll}`)
  }, {fake: {libraryScenario: 'stress', bulkSongs: 20000}})

  const field = (page) => page.getByRole('textbox', {name: 'Search your library, or paste a link'})

  await test('Search: typing opens the page with a top result; a kind alone shows the full list; opening is remembered', async (page) => {
    await field(page).fill('Mira Halden')
    await page.locator('#main h1', {hasText: 'Results for “Mira Halden”'}).waitFor()
    const top = page.getByRole('region', {name: 'Top result'})
    await top.getByRole('button', {name: /^Mira Halden, Artist/}).waitFor()
    const chips = page.getByRole('group', {name: 'Filter results'})
    assert.deepEqual(await chips.getByRole('button').allTextContents(), ['All', 'Songs', 'Artists', 'Albums', 'Videos', 'Playlists', 'Photos'])
    await chips.getByRole('button', {name: 'Songs'}).click()
    assert.equal(await chips.getByRole('button', {name: 'Songs'}).getAttribute('aria-pressed'), 'true')
    await page.getByRole('list', {name: 'Songs'}).locator('.row-title', {hasText: 'Tidal (Night Version)'}).waitFor()
    await chips.getByRole('button', {name: 'Photos'}).click()
    await page.getByText('No photos match').waitFor()
    await chips.getByRole('button', {name: 'All'}).click()
    await top.getByRole('button', {name: /^Mira Halden, Artist/}).click()
    await page.locator('#main h1', {hasText: 'Mira Halden'}).waitFor()

    await page.getByRole('button', {name: 'Clear search'}).click()
    await field(page).focus()
    await field(page).fill('x')
    await field(page).fill('')
    const recent = page.getByRole('region', {name: 'Recent searches'})
    await recent.getByRole('button', {name: 'Mira Halden', exact: true}).waitFor()
    await page.getByRole('region', {name: 'Look around'}).getByRole('button', {name: 'Music'}).waitFor()
    await recent.getByRole('button', {name: 'Mira Halden', exact: true}).click()
    assert.equal(await field(page).inputValue(), 'Mira Halden')
    await field(page).fill('')
    await recent.getByRole('button', {name: 'Forget Mira Halden'}).click()
    await recent.waitFor({state: 'detached'})
  })

  await test('Search: nothing found still offers the YouTube search', async (page) => {
    await field(page).fill('zzzz qqqq')
    await page.getByText('Nothing in your library matches “zzzz qqqq”.').waitFor()
    await page.getByRole('button', {name: 'Search YouTube for zzzz qqqq'}).waitFor()
    assert.equal(await page.getByRole('region', {name: 'Top result'}).count(), 0)
  })

}
