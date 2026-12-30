// Settings › Server on the Windows app (connecting to a Keepfin Server) and the header link button. Registered by smoke-ui-flows.mjs. The server
// answers come from the fake bridge (serverConnect/serverState/... fakes, synthetic), so these prove what the UI sends and shows, not a real server.
// DEVICES_SHOTS=<folder> saves screenshots (the connect form, the combine review, the link button).
import {ROW} from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const shots = process.env.DEVICES_SHOTS
if (shots) fs.mkdirSync(shots, {recursive: true})
const shoot = async (page, name) => {
  if (shots) await page.screenshot({path: path.join(shots, `${name}.png`)})
}

export async function registerServerSuite({test, sent, last, calls}) {
  const openServer = async (page) => {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Server'}).click()
    await sent(page, 'serverState')
  }
  const chip = (page) => page.locator('.link-trigger')
  const linkWordsOf = async (page) => (await page.locator('.link-trigger').getAttribute('aria-label')).replace(/\. Account and status$/, '')
  const connectWindow = (page) => page.getByRole('dialog', {name: 'Connect to a Keepfin Server'})
  const openWindow = async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Connect to a server'}).click()
    return connectWindow(page)
  }
  const found = (win) => win.getByRole('list', {name: 'Servers found'}).getByRole('button', {name: /192\.168\.1\.10:8420/})
  const typeAddress = async (win, address) => {
    await win.getByLabel('Not listed? Type its address').fill(address)
    await win.getByRole('button', {name: 'Continue'}).click()
  }
  const signIn = async (win, {person = 'Hisham', password = 'correct horse'} = {}) => {
    await win.getByLabel('Your name').fill(person)
    await win.getByLabel('Password', {exact: true}).fill(password)
    await win.getByRole('button', {name: 'Sign in', exact: true}).click()
  }
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  // what only the desktop has on these two pages (issue #82)
  const openPage = async (page, label) => {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: label}).click()
  }
  for (const server of [true, false]) {
    await test(
      `server: ${server ? 'the web page leaves out' : 'the desktop keeps'} Start over, the Windows group and the music on this computer`,
      async (page) => {
        const panel = page.locator('.settings-panel')
        const desktopOnly = async (expected, ...parts) => {
          for (const part of parts) assert.equal(await part.count(), expected)
        }
        await openPage(page, 'Storage & copies')
        await page.getByText('Main storage: your Keepfin folder').waitFor()
        await desktopOnly(server ? 0 : 1, panel.getByRole('button', {name: 'Delete everything'}), panel.getByRole('heading', {name: 'Windows', exact: true}))
        if (server) assert.doesNotMatch(await panel.innerText(), /this PC/i)
        await openPage(page, 'Library & playback')
        await page.getByRole('radiogroup', {name: 'Keepfin mode'}).waitFor()
        await desktopOnly(server ? 0 : 1, panel.getByRole('switch', {name: 'Show the music on this PC'}))
        if (server) assert.doesNotMatch(await panel.innerText(), /this PC/i)
      },
      {server, fake: {libraryScenario: 'v2'}},
    )
  }

  for (const mode of ['dark', 'light']) {
    await test(`server (${mode}): Connect opens a window that finds the servers, then signs in to the chosen one and shows who is signed in`, async (page) => {
      await openServer(page)
      assert.match(await page.locator('.settings-panel').textContent(), /Use a Keepfin Server as the main home of your library\. This PC keeps a full copy and keeps working when the server is off\./)
      await page.getByRole('button', {name: 'Connect to a server'}).click()
      const win = connectWindow(page)
      await win.getByRole('heading', {name: 'Connect to your Keepfin Server'}).waitFor()
      await sent(page, 'serverFind')
      await found(win).waitFor()
      const list = win.getByRole('list', {name: 'Servers found'})
      assert.equal(await list.getByRole('button').count(), 1, 'a server that is not set up yet is listed but cannot be chosen')
      assert.match(await list.textContent(), /192\.168\.1\.40:8420.*Not set up yet/)
      await shoot(page, `server-connect-pick-${mode}`)
      assert.equal(await overflow(page), 0)
      await found(win).click()
      await win.getByRole('heading', {name: 'Sign in', exact: true}).waitFor()
      assert.match(await win.textContent(), /192\.168\.1\.10:8420/)
      assert.equal(await win.getByRole('button', {name: 'Sign in', exact: true}).isDisabled(), true, 'nothing to send yet')
      await shoot(page, `server-connect-signin-${mode}`)
      await signIn(win)
      await sent(page, 'serverConnect')
      const args = (await last(page, 'serverConnect')).server
      assert.equal(args.url, 'http://192.168.1.10:8420')
      assert.equal(args.person, 'Hisham')
      assert.equal(args.password, 'correct horse')
      assert.ok(args.deviceName, 'this PC is named')
      await win.waitFor({state: 'detached'})
      await page.getByText('Signed in as').waitFor()
      const text = await page.locator('.settings-panel').textContent()
      assert.match(text, /http:\/\/192\.168\.1\.10:8420/)
      assert.match(text, /Hisham/)
      assert.match(text, /Connected/)
      assert.equal(await linkWordsOf(page), 'Home server')
      assert.equal(await overflow(page), 0)
    }, {theme: mode})
  }

  await test('server: a wrong password and an unreachable server are explained inline, and the window stays', async (page) => {
    const win = await openWindow(page)
    await found(win).click()
    await signIn(win, {password: 'wrong'})
    await win.getByText('The name or password is not right.').waitFor()
    await win.getByRole('button', {name: '‹ Choose another server'}).click()
    await typeAddress(win, 'http://unreachable.local:8420')
    await signIn(win)
    await win.getByText(/could not reach that server/).waitFor()
    assert.equal((await calls(page, 'serverConnect')).length, 2)
    assert.equal(await page.getByText('Signed in as').count(), 0, 'never shown as connected')
  })

  await test('server: a typed address that is not a web address is explained without asking the engine; Escape closes the window', async (page) => {
    const win = await openWindow(page)
    await typeAddress(win, 'ftp://home')
    await win.getByText(/does not look right/).waitFor()
    assert.equal((await calls(page, 'serverConnect')).length, 0)
    await page.keyboard.press('Escape')
    await win.waitFor({state: 'detached'})
    await page.getByRole('button', {name: 'Connect to a server'}).waitFor()
  })

  await test('server: an empty library joins the server and says so while it does', async (page) => {
    const win = await openWindow(page)
    await typeAddress(win, '192.168.1.10:8420')
    await signIn(win, {person: 'newpc'})
    await win.getByText('Bringing your library from the server…').waitFor()
    assert.equal(await win.getByLabel('Password', {exact: true}).count(), 0, 'the form gives way to the progress')
    assert.equal(await win.getByRole('button', {name: 'Close'}).count(), 0, 'nothing to close while it joins')
  })

  await test('server: a PC with its own library is taken through the Combine review in the window, then Combine starts it', async (page) => {
    const win = await openWindow(page)
    await found(win).click()
    await signIn(win, {person: 'busy'})
    await win.getByText('Step 3 of 3').waitFor()
    await shoot(page, 'server-connect-combine')
    await win.getByRole('button', {name: 'Review and combine'}).click()
    const step = page.locator('dialog.devices-setup')
    await step.getByRole('heading', {name: 'Combine with the server'}).waitFor()
    await step.getByRole('radio').first().waitFor()
    const text = await step.textContent()
    assert.match(text, /Combine this PC’s library with your library on the server\./)
    assert.match(text, /Keepfin Server has 1,326 items\. This PC has 210 items\./)
    assert.doesNotMatch(text, /separate/i, 'the server has no Separate')
    assert.equal(await step.getByRole('radio', {name: /Keepfin Server’s library/}).isChecked(), true)
    await shoot(page, 'server-combine-choose')
    await step.getByRole('button', {name: 'Review'}).click()
    await step.getByText('Your files stay where they are. Nothing is deleted.').waitFor()
    await shoot(page, 'server-combine-review')
    await step.getByRole('button', {name: 'Combine', exact: true}).click()
    await sent(page, 'serverCombineStart')
    assert.equal((await last(page, 'serverCombineStart')).combine.keep, 'theirs')
    await win.getByRole('group', {name: 'Combining with the server'}).waitFor()
    // done: the server's library is this PC's too, and the window has closed
    await page.getByText('Signed in as').waitFor({timeout: 6000})
    assert.equal(await win.count(), 0)
    assert.equal(await page.getByRole('button', {name: 'Review and combine'}).count(), 0)
  }, {height: 1300})

  await test('server: leaving the Combine review with Later drops it', async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Review and combine'}).click()
    const step = page.locator('dialog.devices-setup')
    await step.getByRole('radio').first().waitFor()
    await step.getByRole('button', {name: 'Later'}).click()
    await sent(page, 'serverCombineCancel')
    assert.equal((await calls(page, 'serverCombineStart')).length, 0, 'nothing changed')
    await page.getByRole('button', {name: 'Review and combine'}).waitFor()
  }, {fake: {server: 'combine'}, height: 1300})

  const linkButton = (page) => page.locator('.link-trigger')
  const pill = (page) => page.locator('.status-pill')
  /** The picture's name starts with the state's words (it has no words of its own on screen). */
  const linkSays = (page, words) => page.waitForFunction((w) => document.querySelector('.link-trigger')?.getAttribute('aria-label') === `${w}. Account and status`, words)
  const pillSays = (page, words) => page.waitForFunction((w) => document.querySelector('.status-pill .status-words')?.textContent?.trim() === w, words)
  const menuOf = (page) => page.getByRole('menu')
  const setServer = (page, patch) => page.evaluate((p) => window.__fake.serverSet(p), patch)
  await test('server: the picture says where the library is; the pill shows only what is not normal; the picture and the search stay put', async (page) => {
    await linkSays(page, 'Home server')
    assert.equal(await pill(page).count(), 0, 'all is well: no pill')
    const at = async () => ({pic: await linkButton(page).boundingBox(), search: await page.locator('.app-search').boundingBox()})
    const before = await at()
    await shoot(page, 'link-connected')
    await setServer(page, {connection: {url: 'http://home.tail1234.ts.net:8420', personName: 'Hisham', libraryId: 'lib-server', addresses: ['http://home.tail1234.ts.net:8420']}})
    await linkSays(page, 'Home server · Tailscale')
    await setServer(page, {connection: {url: 'http://127.0.0.1:8420', personName: 'Hisham', libraryId: 'lib-server', addresses: ['http://127.0.0.1:8420']}})
    await linkSays(page, 'Home server · this PC')
    await setServer(page, {connection: {url: 'http://192.168.1.10:8420', personName: 'Hisham', libraryId: 'lib-server', addresses: ['http://192.168.1.10:8420']}, status: {state: 'syncing'}})
    await linkSays(page, 'Syncing…')
    assert.equal(await pill(page).count(), 0, 'a quick sync never shows the pill')
    await pillSays(page, 'Syncing…')
    await setServer(page, {status: {state: 'offline', lastSyncAt: Date.now() - 60000}})
    await pillSays(page, 'Server off · working on this PC')
    await linkSays(page, 'Server off · working on this PC')
    const after = await at()
    assert.deepEqual(after.pic, before.pic, 'the picture stays where it was')
    assert.deepEqual([after.search.x, after.search.y, after.search.height], [before.search.x, before.search.y, before.search.height], 'the search stays where it was (it may give up width)')
    const box = await pill(page).boundingBox()
    assert.ok(after.search.x + after.search.width <= box.x + 0.5 && box.x + box.width <= after.pic.x, 'the pill sits between the search and the buttons')
    await shoot(page, 'link-offline')
    await setServer(page, {status: {state: 'signedOut'}})
    await pillSays(page, 'Sign in again')
    await setServer(page, {status: {state: 'removed'}})
    await pillSays(page, 'Removed from the server')
    await setServer(page, {status: {state: 'offline', lastSyncAt: Date.now() - 60000}})
    await pillSays(page, 'Server off · working on this PC')
    // the pill opens the same menu as the picture
    await pill(page).click()
    assert.match(await menuOf(page).textContent(), /Server off · this PC keeps working and catches up later/)
    await page.keyboard.press('Escape')
    await menuOf(page).waitFor({state: 'detached'})
    await linkButton(page).click()
    const menu = menuOf(page)
    await menu.waitFor()
    const text = await menu.textContent()
    assert.match(text, /Hisham/)
    assert.match(text, /Signed in to 192\.168\.1\.10:8420/)
    assert.match(text, /Server off · this PC keeps working and catches up later/)
    assert.match(text, /Synced /)
    await shoot(page, 'link-menu-offline')
    await menu.getByRole('menuitem', {name: 'Server settings'}).click()
    await page.getByText('Signed in as').waitFor()
    assert.match(await page.locator('.settings-panel').textContent(), /Server off · working on this PC/)
    assert.equal(await overflow(page), 0)
  }, {fake: {server: 'connected'}})

  await test('server: a reconnect while the pill menu is open keeps the menu; when it closes, focus moves to the picture', async (page) => {
    await pillSays(page, 'Server off · working on this PC')
    await pill(page).focus()
    await page.keyboard.press('Enter')
    await menuOf(page).waitFor()
    await setServer(page, {status: {state: 'connected', lastSyncAt: Date.now()}})
    await linkSays(page, 'Home server')
    assert.equal(await menuOf(page).count(), 1, 'the open menu stays')
    await page.keyboard.press('Escape')
    await menuOf(page).waitFor({state: 'detached'})
    await pill(page).waitFor({state: 'detached'})
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('link-trigger')), true, 'focus is on the picture')
  }, {fake: {server: 'offline'}})

  // the narrowest windows show the dot alone, a middle width the first words, a wide one the whole line
  for (const [scale, width, shows] of [[100, 560, 'dot'], [140, 784, 'dot'], [140, 1000, 'Server off'], [140, 1100, 'Server off'], [100, 900, 'Server off'], [100, 1280, 'Server off · working on this PC']]) {
    await test(`server: in a ${width} px window at ${scale}% the pill, the search and the buttons never overlap`, async (page) => {
      await pill(page).waitFor()
      await shoot(page, `link-offline-${width}-${scale}`)
      const visible = await pill(page).locator('.status-words, .status-words-short').evaluateAll((spans) => spans.filter((s) => s.offsetWidth > 0).map((s) => s.textContent))
      assert.deepEqual(visible, shows === 'dot' ? [] : [shows])
      const box = await pill(page).boundingBox()
      const end = await page.locator('.app-bar-end').boundingBox()
      const search = await page.locator('.app-search').boundingBox()
      assert.ok(box.x + box.width <= end.x + 0.5, `the pill ends before the buttons: ${JSON.stringify({box, end})}`)
      assert.ok(search.x + search.width <= box.x + 0.5, `the search ends before the pill: ${JSON.stringify({search, box})}`)
      assert.ok(end.x + end.width <= page.viewportSize().width + 0.5, 'the buttons stay on screen')
    }, {fake: {server: 'offline', update: 'ready'}, scale, width})
  }

  await test('server: the header button menu has Sync now, Pause and Leave (each asks first, with the core words)', async (page) => {
    await linkButton(page).click()
    await menuOf(page).waitFor()
    assert.deepEqual((await menuOf(page).getByRole('menuitem').allTextContents()).map((s) => s.trim()), ['Sync now', 'Server settings', 'Pause using the server…', 'Leave the server…'])
    // the top lines (who, where signed in) are small capitals; the state lines are plain
    assert.equal(await menuOf(page).locator('.menu-heading:not(.menu-heading-plain)').count(), 2)
    await shoot(page, 'link-menu-connected')
    await menuOf(page).getByRole('menuitem', {name: 'Sync now'}).click()
    await sent(page, 'serverSyncNow')
    // Pause with files only the server holds: it asks whether to get them first
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Pause using the server…'}).click()
    const pause = page.getByRole('dialog')
    await pause.getByText(/12 items \(3\.4 GB\) are only on your server\. Get them on this PC first\?/).waitFor()
    await pause.getByRole('button', {name: 'Cancel'}).click()
    assert.equal((await calls(page, 'serverPause')).length, 0)
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Pause using the server…'}).click()
    await page.getByRole('dialog').getByRole('button', {name: 'Get them, then pause'}).click()
    await sent(page, 'serverPause')
    assert.deepEqual((await last(page, 'serverPause')).server.pause, {getFirst: true})
    await linkSays(page, 'Paused')
    // paused: start again, or Leave (which says what this PC keeps)
    await linkButton(page).click()
    assert.deepEqual((await menuOf(page).getByRole('menuitem').allTextContents()).map((s) => s.trim()), ['Start using the server again', 'Server settings', 'Leave the server…'])
    await menuOf(page).getByRole('menuitem', {name: 'Start using the server again'}).click()
    await sent(page, 'serverResume')
    await linkSays(page, 'Home server')
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Leave the server…'}).click()
    const leave = page.getByRole('dialog')
    await leave.getByText(/This PC keeps the 412 items it holds\. 12 items stay only on your server/).waitFor()
    await leave.getByRole('button', {name: 'Cancel'}).click()
    assert.equal((await calls(page, 'serverDisconnect')).length, 0)
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Leave the server…'}).click()
    await page.getByRole('dialog').getByRole('button', {name: 'Leave', exact: true}).click()
    await sent(page, 'serverDisconnect')
    await linkSays(page, 'This PC')
  }, {fake: {server: 'connected'}})

  await test('server: Pause now (nothing to get first) pauses without fetching', async (page) => {
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Pause using the server…'}).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(/Pause using the server\? this PC keeps working on its own/).waitFor()
    await dialog.getByRole('button', {name: 'Pause', exact: true}).click()
    await sent(page, 'serverPause')
    assert.deepEqual((await last(page, 'serverPause')).server.pause, {getFirst: false})
  }, {fake: {server: 'connected', serverOnly: 0}})

  await test('server: signed out or removed, the menu offers Sign in again or Forget the server; not connected it says This PC and offers Connect', async (page) => {
    await linkButton(page).click()
    await menuOf(page).getByRole('menuitem', {name: 'Sign in again'}).click()
    const win = connectWindow(page)
    await win.getByRole('heading', {name: 'Sign in again'}).waitFor()
    await page.keyboard.press('Escape')
    await win.waitFor({state: 'detached'})
    await setServer(page, {status: {state: 'removed'}})
    await linkButton(page).click()
    assert.deepEqual((await menuOf(page).getByRole('menuitem').allTextContents()).map((s) => s.trim()), ['Forget the server', 'Server settings'])
    await page.keyboard.press('Escape')
    await menuOf(page).waitFor({state: 'detached'})
    await setServer(page, {connection: undefined, status: {state: 'idle'}})
    await linkSays(page, 'This PC')
    await linkButton(page).click()
    assert.match(await menuOf(page).textContent(), /Your library is on this PC\./)
    await shoot(page, 'link-menu-none')
    await menuOf(page).getByRole('menuitem', {name: 'Connect to a server'}).click()
    await connectWindow(page).waitFor()
  }, {fake: {server: 'signedOut'}})
  await test('server: Sync now asks the engine and the state line follows', async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Sync now'}).click()
    await sent(page, 'serverSyncNow')
    await page.getByRole('status').filter({hasText: 'Syncing…'}).first().waitFor()
    await page.getByRole('status').filter({hasText: /^Connected$/}).first().waitFor()
  }, {fake: {server: 'connected'}})

  await test('server: Leave the server asks first, keeps the server when cancelled, and leaves it when confirmed', async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Leave the server'}).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(/This PC keeps the 412 items it holds/).waitFor()
    await dialog.getByRole('button', {name: 'Cancel'}).click()
    assert.equal((await calls(page, 'serverDisconnect')).length, 0)
    await page.getByRole('button', {name: 'Leave the server'}).click()
    await page.getByRole('dialog').getByRole('button', {name: 'Leave', exact: true}).click()
    await sent(page, 'serverDisconnect')
    await page.getByRole('heading', {name: 'Connect to a server'}).waitFor()
  }, {fake: {server: 'connected'}})

  await test('server: items the server had no room for are listed with their words', async (page) => {
    await openServer(page)
    await page.getByText('2 items are only on this PC').waitFor()
    const list = page.getByRole('list', {name: 'Only on this PC'})
    assert.equal(await list.getByRole('listitem').count(), 2)
    assert.match(await list.textContent(), /Night Ferry\.mp4.*no room on the server/)
  }, {fake: {server: 'connected', serverNotOn: true}})

  await test('server: the addresses list marks the one in use, adds a Tailscale address through the engine and never removes the last', async (page) => {
    await openServer(page)
    const list = page.getByRole('list', {name: 'Server addresses'})
    assert.equal(await list.getByRole('listitem').count(), 1)
    assert.match(await list.textContent(), /In use now/)
    assert.equal(await list.getByRole('button', {name: /^Remove/}).count(), 0, 'the last address has no Remove')
    await page.getByLabel('Add address').fill('http://unreachable.ts.net:8420')
    await page.getByRole('button', {name: 'Add address'}).click()
    await page.getByText(/Nothing answered at that address/).waitFor()
    assert.equal(await list.getByRole('listitem').count(), 1, 'an address that did not answer is not kept')
    await page.getByLabel('Add address').fill('my-server.tail1234.ts.net:8420')
    await page.getByRole('button', {name: 'Add address'}).click()
    await sent(page, 'serverAddressAdd')
    assert.equal((await last(page, 'serverAddressAdd')).server.address, 'http://my-server.tail1234.ts.net:8420')
    await list.getByRole('listitem').nth(1).waitFor()
    await shoot(page, 'server-addresses')
    await list.getByRole('button', {name: /^Remove http:\/\/my-server/}).click()
    await sent(page, 'serverAddressRemove')
    assert.equal(await list.getByRole('listitem').count(), 1)
    assert.equal(await overflow(page), 0)
  }, {fake: {server: 'connected'}})

  for (const mode of ['dark', 'light']) {
    await test(`server (${mode}): On this PC shows the usage and the always-kept list, changes the size and lets an entry go`, async (page) => {
      await openServer(page)
      const keep = page.locator('#setting-server-keep')
      await keep.getByRole('heading', {name: 'On this PC', exact: true}).waitFor()
      assert.equal(await keep.getByRole('radio', {name: /Automatic/}).isChecked(), true)
      assert.match(await keep.textContent(), /8\.4 GB of 20 GB/)
      await shoot(page, `server-keep-${mode}`)
      const always = keep.getByRole('list', {name: 'Keep on this PC'})
      assert.match(await always.textContent(), /Gym/)
      assert.match(await always.textContent(), /Running/)
      await keep.getByLabel('Use up to').fill('30')
      await keep.getByLabel('Use up to').blur()
      await sent(page, 'serverKeepSet')
      assert.deepEqual((await last(page, 'serverKeepSet')).server.keep, {mode: 'auto', capBytes: 30 * 1024 ** 3})
      await always.getByRole('button', {name: /Remove Gym/}).click()
      await sent(page, 'serverAlwaysSet')
      assert.deepEqual((await last(page, 'serverAlwaysSet')).server.always, {kind: 'space', id: 'sp-gym', on: false})
      await page.waitForFunction(() => !document.querySelector('#server-keep')?.textContent?.includes('Gym'))
      await keep.getByRole('radio', {name: /Keep everything/}).check()
      await sent(page, 'serverKeepSet')
      assert.equal((await last(page, 'serverKeepSet')).server.keep.mode, 'everything')
      await keep.getByLabel('Use up to').waitFor({state: 'detached'})
      assert.equal(await overflow(page), 0)
    }, {theme: mode, fake: {server: 'connected'}})
  }

  await test('server: "Download on this PC even when the server is reachable" is off and saves when switched on', async (page) => {
    await openServer(page)
    const row = page.getByRole('switch', {name: 'Download on this PC even when the server is reachable'})
    assert.equal(await row.isChecked(), false)
    await row.click()
    await sent(page, 'updateSettings')
    assert.equal((await last(page, 'updateSettings')).settings.downloadHereWithServer, true)
  }, {fake: {server: 'connected'}})
  // a whole space or playlist is kept from its own menu, as on the phone; without a server nothing leaves this PC, so it is not offered
  const openLibrarySpace = async (page, name) => {
    await page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name: 'Library'}).click()
    if (name === 'Music') return page.getByRole('region', {name: 'Spaces', exact: true}).getByRole('button', {name: /^Music/}).click()
    await page.getByRole('navigation', {name: 'Your library'}).getByRole('button', {name: new RegExp(`^${name}`)}).click()
  }
  await test('server: a space and a playlist offer Keep on this PC from their menus, then Stop keeping', async (page) => {
    await openLibrarySpace(page, 'Music')
    await page.getByRole('button', {name: 'Music options'}).click()
    await page.getByRole('menuitem', {name: 'Keep on this PC'}).click()
    await sent(page, 'serverAlwaysSet')
    assert.deepEqual((await last(page, 'serverAlwaysSet')).server.always, {kind: 'space', id: 'music', on: true})
    await page.getByRole('button', {name: 'Music options'}).click()
    await page.getByRole('menuitem', {name: 'Stop keeping on this PC'}).waitFor()
    await page.keyboard.press('Escape')
    await page.getByRole('tab', {name: /^Collections/}).click()
    await page.getByRole('region', {name: 'Library content'}).getByRole('button', {name: /^Night drive/}).click()
    await page.getByRole('button', {name: 'More actions for Night drive', exact: true}).click()
    await page.getByRole('menuitem', {name: 'Keep on this PC'}).click()
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'serverAlwaysSet' && c.server.always.kind === 'playlist' && c.server.always.id === 'pl-night' && c.server.always.on === true))
  }, {fake: {server: 'connected'}})
  await test('server: without a server, a space and a playlist menu do not offer Keep on this PC', async (page) => {
    await openLibrarySpace(page, 'Music')
    await page.getByRole('button', {name: 'Music options'}).click()
    await page.getByRole('menuitem', {name: 'Rescan folder'}).waitFor()
    assert.equal(await page.getByRole('menuitem', {name: /Keep on this PC/}).count(), 0)
    await page.keyboard.press('Escape')
    await page.getByRole('tab', {name: /^Collections/}).click()
    await page.getByRole('region', {name: 'Library content'}).getByRole('button', {name: /^Night drive/}).click()
    await page.getByRole('button', {name: 'More actions for Night drive', exact: true}).click()
    await page.getByRole('menuitem', {name: 'Delete playlist'}).waitFor()
    assert.equal(await page.getByRole('menuitem', {name: /Keep on this PC/}).count(), 0)
  })

  await test('server: removed from the server says nothing was deleted and offers to forget it', async (page) => {
    await openServer(page)
    await page.getByText("This PC was removed from the server. Its library is now this PC's own; nothing was deleted.").waitFor()
    assert.equal((await page.locator('.status-pill .status-words').textContent()).trim(), 'Removed from the server')
    await page.getByRole('button', {name: 'Forget the server'}).click()
    await sent(page, 'serverDisconnect')
    await page.getByRole('heading', {name: 'Connect to a server'}).waitFor()
    assert.equal(await linkWordsOf(page), 'This PC')
  }, {fake: {server: 'removed'}})

  await test('server: signed out, Sign in again opens the window at the sign-in step for the same server with the name filled in', async (page) => {
    await openServer(page)
    await page.getByRole('heading', {name: 'Sign in again'}).waitFor()
    assert.equal((await page.locator('.status-pill .status-words').textContent()).trim(), 'Sign in again')
    await page.getByRole('button', {name: 'Sign in again', exact: true}).click()
    const win = connectWindow(page)
    await win.getByRole('heading', {name: 'Sign in again'}).waitFor()
    assert.match(await win.textContent(), /192\.168\.1\.10:8420/)
    assert.equal(await win.getByLabel('Your name').inputValue(), 'Hisham')
    assert.equal(await win.getByRole('button', {name: '‹ Choose another server'}).count(), 0, 'the same server')
    await win.getByLabel('Password', {exact: true}).fill('next time')
    await win.getByRole('button', {name: 'Sign in', exact: true}).click()
    await sent(page, 'serverConnect')
    assert.equal((await last(page, 'serverConnect')).server.url, 'http://192.168.1.10:8420')
    await page.getByText('Signed in as').waitFor()
  }, {fake: {server: 'signedOut'}})

  await test('server: the page Keepfin Server itself serves never shows the Server page or its link button', async (page) => {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    const names = await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button').allTextContents()
    assert.ok(!names.some((name) => /^Server\b/.test(name.trim())), names.join(' | '))
    assert.equal(await chip(page).count(), 0)
    assert.equal((await calls(page, 'serverState')).length, 0, 'nothing asked of an engine that is not there')
  }, {server: true, fake: {server: 'offline'}})

  await test('server: paused shows its page with Start using the server again and Leave', async (page) => {
    await openServer(page)
    await page.getByRole('heading', {name: 'Paused'}).waitFor()
    assert.equal(await linkWordsOf(page), 'Paused')
    await page.getByRole('button', {name: 'Leave the server'}).waitFor()
    await page.getByRole('button', {name: 'Start using the server again'}).click()
    await sent(page, 'serverResume')
    await page.getByText('Signed in as').waitFor()
  }, {fake: {server: 'paused'}})

  const openStorage = async (page) => {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button', {name: 'Storage'}).click()
  }
  await test('free up: it says first how much it frees, asks, removes, and says what it freed', async (page) => {
    await openStorage(page)
    await sent(page, 'serverFreeUp')
    const card = page.locator('#setting-free-up')
    await card.getByText('Frees 12.4 GB. Files stay on your server and your other places.').waitFor()
    await card.getByRole('button', {name: 'Free up space on this PC'}).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Frees 12.4 GB. Files stay on your server and your other places.').waitFor()
    await dialog.getByRole('button', {name: 'Free up space on this PC'}).click()
    await card.getByText('Freed 12.4 GB from 340 files.').waitFor()
    assert.equal((await calls(page, 'serverFreeUp')).filter((c) => c.server.freeUp.preview === false).length, 1)
  }, {fake: {server: 'connected'}})
  await test('free up: with nothing to free it says so and offers no button', async (page) => {
    await openStorage(page)
    await page.locator('#setting-free-up').getByText('Nothing to free: every file here is the only copy').waitFor()
    assert.equal(await page.locator('#setting-free-up').getByRole('button').count(), 0)
  }, {fake: {server: 'connected', freeNothing: true}})

  const openFullPlayer = async (page) => {
    await page.getByRole('navigation', {name: 'Main navigation'}).getByRole('link', {name: 'Library'}).or(page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name: 'Library'})).first().click()
    await page.getByRole('region', {name: 'Spaces', exact: true}).getByRole('button', {name: /^Music/}).click()
    await page.getByRole('button', {name: /^Glass Harbour/}).first().click(ROW)
    await page.getByRole('region', {name: 'Now playing'}).getByRole('button', {name: /Open the player/}).click()
    await page.getByRole('dialog', {name: 'Now playing'}).waitFor()
    await page.waitForURL(/\/playing$/)
  }
  const stays = async (page, path_) => {
    await page.getByRole('dialog', {name: 'Now playing'}).waitFor({state: 'detached'})
    await page.waitForTimeout(600)
    assert.match(new URL(page.url()).pathname, path_)
  }
  await test('server web history: going to another page from the open music player stays there', async (page) => {
    await openFullPlayer(page)
    await page.keyboard.press('Control+l')
    await stays(page, /^\/downloads/)
    await page.goBack()
    await page.waitForFunction(() => !location.pathname.startsWith('/downloads') && location.pathname !== '/playing')
  }, {server: true})
  await test('server web history: opening a space from the open music player, on another tab, stays on the space', async (page) => {
    await openFullPlayer(page)
    await page.getByRole('button', {name: 'Collapse player'}).click()
    await page.getByRole('navigation', {name: 'Main navigation'}).getByRole('link', {name: 'Home'}).or(page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name: 'Home'})).first().click()
    await page.getByRole('region', {name: 'Now playing'}).getByRole('button', {name: /Open the player/}).click()
    await page.waitForURL(/\/playing$/)
    // the player covers the sidebar: the click goes to the button itself (the view changes first, then the tab)
    await page.locator('aside.rail').getByRole('list', {name: 'Spaces'}).locator('button', {hasText: 'Downloads'}).first().dispatchEvent('click')
    await stays(page, /^\/library\/space\/downloads/)
  }, {server: true})

  // The web page Keepfin Server serves: Backups is a group of Settings › Storage, answered here by a stand-in for the server's routes.
  for (const mode of ['dark', 'light']) {
    await test(`server web (${mode}): Backups in Storage lists, adds, runs and removes backups`, async (page) => {
      let rows = [{id: 'b1', person: 'everyone', path: '/mnt/usb/keepfin', mode: 'backup', lastRun: Date.UTC(2026, 10, 21, 9), files: 1204, bytes: 48_300_000_000, held: true, changes: 12}]
      const asked = []
      await page.route('**/api/v1/server/backups**', async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        asked.push(`${request.method()} ${url.pathname}${url.search}`)
        if (request.method() === 'POST' && url.pathname.endsWith('/backups')) {
          const body = request.postDataJSON()
          rows = [...rows, {id: 'b2', files: 0, bytes: 0, ...body}]
          return route.fulfill({status: 201, json: {backup: rows.at(-1)}})
        }
        if (request.method() === 'DELETE') {
          rows = rows.filter((row) => !url.pathname.endsWith('/' + row.id))
          return route.fulfill({json: {ok: true}})
        }
        if (request.method() === 'POST') return route.fulfill({json: {backup: rows[0]}})
        return route.fulfill({json: {backups: rows}})
      })
      await openStorage(page)
      const group = page.locator('#setting-backups')
      await group.getByText('/mnt/usb/keepfin').waitFor()
      await group.getByText(/Everyone · 1,204 files/).waitFor()
      await group.getByText('This run would replace or remove 12 files.', {exact: false}).waitFor()
      await shoot(page, `server-web-backups-${mode}`)
      await group.getByRole('button', {name: 'Apply reviewed changes (12)'}).click()
      await group.getByRole('button', {name: 'Back up now'}).click()
      await group.getByRole('button', {name: 'Add backup'}).click()
      const dialog = page.getByRole('dialog', {name: 'Add a backup'})
      await dialog.getByLabel('Folder on the server').fill('/mnt/nas/hisham')
      await dialog.getByRole('radio', {name: 'Mirror'}).click()
      await shoot(page, `server-web-backups-add-${mode}`)
      await dialog.getByRole('button', {name: 'Add backup'}).click()
      await group.getByText('/mnt/nas/hisham').waitFor()
      await group.getByRole('button', {name: 'Remove'}).first().click()
      await group.getByRole('group', {name: 'Remove'}).getByText('Stop this backup? The files already in the folder stay there.').waitFor()
      await group.getByRole('group', {name: 'Remove'}).getByRole('button', {name: 'Remove'}).click()
      await group.getByText('/mnt/usb/keepfin').waitFor({state: 'detached'})
      assert.ok(asked.includes('POST /api/v1/server/backups/b1/run?confirmHeld=true'), asked.join(' | '))
      assert.ok(asked.includes('POST /api/v1/server/backups/b1/run'), asked.join(' | '))
      assert.ok(asked.includes('DELETE /api/v1/server/backups/b1'), asked.join(' | '))
      assert.equal(await overflow(page), 0)
    }, {server: true, theme: mode, fake: {server: 'offline'}})
  }
}
