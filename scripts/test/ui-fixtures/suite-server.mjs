// Settings › Server on the Windows app (connecting to a Keepfin Server) and the header chip. Registered by smoke-ui-flows.mjs. The server
// answers come from the fake bridge (serverConnect/serverState/... fakes, synthetic), so these prove what the UI sends and shows, not a real server.
// DEVICES_SHOTS=<folder> saves screenshots (the connect form, the combine review, the chip).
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
  const chip = (page) => page.locator('.server-chip')
  const fill = async (page, {address = '192.168.1.10:8420', person = 'Hisham', password = 'correct horse'} = {}) => {
    await page.getByLabel('Server address').fill(address)
    await page.getByLabel('Your name').fill(person)
    await page.getByLabel('Password', {exact: true}).fill(password)
  }
  const connect = (page) => page.getByRole('button', {name: 'Connect', exact: true})
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  for (const mode of ['dark', 'light']) {
    await test(`server (${mode}): connecting sends the address, name, password and this PC's name, then shows who is signed in`, async (page) => {
      await openServer(page)
      assert.match(await page.locator('.settings-panel').textContent(), /Use a Keepfin Server as the main home of your library\. This PC keeps a full copy and keeps working when the server is off\./)
      assert.equal(await page.getByLabel('Server address').getAttribute('placeholder'), 'http://192.168.1.10:8420')
      assert.equal(await connect(page).isDisabled(), true, 'nothing to send yet')
      await fill(page)
      await shoot(page, `server-connect-${mode}`)
      await connect(page).click()
      await sent(page, 'serverConnect')
      const args = (await last(page, 'serverConnect')).server
      assert.equal(args.url, 'http://192.168.1.10:8420')
      assert.equal(args.person, 'Hisham')
      assert.equal(args.password, 'correct horse')
      assert.ok(args.deviceName, 'this PC is named')
      await page.getByText('Signed in as').waitFor()
      const text = await page.locator('.settings-panel').textContent()
      assert.match(text, /http:\/\/192\.168\.1\.10:8420/)
      assert.match(text, /Hisham/)
      assert.match(text, /Connected/)
      assert.equal(await chip(page).count(), 0, 'connected and idle: no chip')
      assert.equal(await overflow(page), 0)
    }, {theme: mode})
  }

  await test('server: a wrong password and an unreachable server are explained inline, and the form stays', async (page) => {
    await openServer(page)
    await fill(page, {password: 'wrong'})
    await connect(page).click()
    await page.getByText('The name or password is not right.').waitFor()
    await fill(page, {address: 'http://unreachable.local:8420'})
    await connect(page).click()
    await page.getByText(/could not reach that server/).waitFor()
    assert.equal((await calls(page, 'serverConnect')).length, 2)
    assert.equal(await page.getByText('Signed in as').count(), 0, 'never shown as connected')
  })

  await test('server: an address that is not a web address is explained without asking the engine', async (page) => {
    await openServer(page)
    await fill(page, {address: 'ftp://home'})
    await connect(page).click()
    await page.getByText(/does not look right/).waitFor()
    assert.equal((await calls(page, 'serverConnect')).length, 0)
  })

  await test('server: an empty library joins the server and says so while it does', async (page) => {
    await openServer(page)
    await fill(page, {person: 'newpc'})
    await connect(page).click()
    await page.getByText('Bringing your library from the server…').waitFor()
    assert.equal(await page.getByLabel('Password', {exact: true}).count(), 0, 'the form gives way to the progress')
  })

  await test('server: a PC with its own library is taken through the Combine review, then Combine starts it', async (page) => {
    await openServer(page)
    await fill(page, {person: 'busy'})
    await connect(page).click()
    await page.getByRole('button', {name: 'Review and combine'}).click()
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
    await page.getByRole('group', {name: 'Combining with the server'}).waitFor()
    // done: the server's library is this PC's too
    await page.getByText('Signed in as').waitFor({timeout: 6000})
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

  await test('server: the header chip appears while the server is offline or syncing and goes away when it is back; it opens Server settings', async (page) => {
    assert.equal(await chip(page).count(), 0, 'connected and idle: nothing shown')
    await page.evaluate(() => window.__fake.serverSet({status: {state: 'offline', lastSyncAt: Date.now() - 60000}}))
    await chip(page).waitFor()
    assert.equal((await chip(page).textContent()).trim(), 'Server offline · working on this PC')
    await shoot(page, 'server-chip-offline')
    await page.evaluate(() => window.__fake.serverSet({status: {state: 'syncing'}}))
    await page.waitForFunction(() => document.querySelector('.server-chip')?.textContent?.trim() === 'Syncing…')
    await page.evaluate(() => window.__fake.serverSet({status: {state: 'connected', lastSyncAt: Date.now()}}))
    await chip(page).waitFor({state: 'detached'})
    await page.evaluate(() => window.__fake.serverSet({status: {state: 'offline'}}))
    await chip(page).click()
    await page.getByText('Signed in as').waitFor()
    assert.match(await page.locator('.settings-panel').textContent(), /Server offline · working on this PC/)
    assert.equal(await overflow(page), 0)
  }, {fake: {server: 'connected'}})

  await test('server: Sync now asks the engine and the state line follows', async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Sync now'}).click()
    await sent(page, 'serverSyncNow')
    await page.getByRole('status').filter({hasText: 'Syncing…'}).first().waitFor()
    await page.getByRole('status').filter({hasText: /^Connected$/}).first().waitFor()
  }, {fake: {server: 'connected'}})

  await test('server: Stop using the server asks first, keeps the server when cancelled, and leaves it when confirmed', async (page) => {
    await openServer(page)
    await page.getByRole('button', {name: 'Stop using the server'}).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('This PC keeps its library and every file. Changes stop going to the server.').waitFor()
    await dialog.getByRole('button', {name: 'Cancel'}).click()
    assert.equal((await calls(page, 'serverDisconnect')).length, 0)
    await page.getByRole('button', {name: 'Stop using the server'}).click()
    await page.getByRole('dialog').getByRole('button', {name: 'Stop using the server'}).click()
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
      const always = keep.getByRole('list', {name: 'Always on this PC'})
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
  await test('server: removed from the server says nothing was deleted and offers to forget it', async (page) => {
    await openServer(page)
    await page.getByText('This PC was removed from the server. Its library is now this PC’s own; nothing was deleted.').waitFor()
    assert.match((await chip(page).textContent()).trim(), /Removed from the server/)
    await page.getByRole('button', {name: 'Forget the server'}).click()
    await sent(page, 'serverDisconnect')
    await page.getByRole('heading', {name: 'Connect to a server'}).waitFor()
    assert.equal(await chip(page).count(), 0)
  }, {fake: {server: 'removed'}})

  await test('server: signed out shows the form again with the address and name filled in', async (page) => {
    await openServer(page)
    await page.getByRole('heading', {name: 'Sign in to the server again'}).waitFor()
    assert.equal(await page.getByLabel('Server address').inputValue(), 'http://192.168.1.10:8420')
    assert.equal(await page.getByLabel('Your name').inputValue(), 'Hisham')
    assert.match((await chip(page).textContent()).trim(), /Sign in to the server again/)
    await page.getByLabel('Password', {exact: true}).fill('next time')
    await page.getByRole('button', {name: 'Sign in', exact: true}).click()
    await sent(page, 'serverConnect')
    await page.getByText('Signed in as').waitFor()
  }, {fake: {server: 'signedOut'}})

  await test('server: the page Keepfin Server itself serves never shows the Server page or its chip', async (page) => {
    await page.locator('aside.rail').getByRole('button', {name: 'Settings', exact: true}).click()
    const names = await page.getByRole('navigation', {name: 'Settings sections'}).getByRole('button').allTextContents()
    assert.ok(!names.some((name) => /^Server\b/.test(name.trim())), names.join(' | '))
    assert.equal(await chip(page).count(), 0)
    assert.equal((await calls(page, 'serverState')).length, 0, 'nothing asked of an engine that is not there')
  }, {server: true, fake: {server: 'offline'}})
}
