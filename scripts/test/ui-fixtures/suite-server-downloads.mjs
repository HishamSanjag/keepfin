// Downloads on the person's own server (FILES-AND-PLACES section 7) on the Windows app: a normal row with "on your server", the waiting row with
// "Download on this PC instead", the file coming down, and the history from the server and other devices. The engine's answers come from the
// fake bridge (SYNTHETIC); the real engine against a real server is apps/server/server-jobs-rows.test.ts.
import assert from 'node:assert/strict'

export async function registerServerDownloadsSuite({test, sent, last}) {
  const downloads = (page) => page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name: 'Downloads'}).click()
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const rowOf = (page) => page.getByRole('listitem', {name: /Server clip s1/})
  const fake = (extra) => ({server: 'connected', serverDownloads: 'working', ...extra})

  for (const mode of ['dark', 'light']) {
    await test(`server downloads (${mode}): a download on the server is a normal row with one quiet word, not an "On other devices" row`, async (page) => {
      await downloads(page)
      const row = rowOf(page)
      await row.waitFor()
      const text = await row.textContent()
      assert.match(text, /on your server/)
      assert.ok(await row.getByText('on your server').isVisible(), '"on your server" is on screen while it downloads, not only in the text')
      assert.match(text, /1080p · MP4/)
      assert.match(text, /40%/)
      assert.equal(await page.getByRole('region', {name: 'On other devices'}).count(), 0)
      assert.equal(await page.getByRole('region', {name: 'On your server'}).count(), 0, 'no section of its own')
      assert.equal(await page.getByRole('region', {name: 'In progress'}).getByRole('listitem', {name: /Server clip s1/}).count(), 1, 'it is in progress')
      assert.equal(await row.locator('.thumb img').count(), 1, 'its picture is shown')
      for (const name of ['Pause', 'Cancel download']) assert.equal(await row.getByRole('button', {name}).count(), 1)
      await row.getByRole('button', {name: 'Pause'}).click()
      assert.deepEqual((await last(page, 'serverJobAct')).server.job, {requestId: 's1', action: 'pause'})
      await row.getByText('Paused').waitFor()
      assert.equal(await overflow(page), 0)
    }, {theme: mode, fake: fake({})})
  }

  await test('server downloads: Cancel is sent to the server', async (page) => {
    await downloads(page)
    await rowOf(page).getByRole('button', {name: 'Cancel download'}).click()
    assert.deepEqual((await last(page, 'serverJobAct')).server.job, {requestId: 's1', action: 'cancel'})
    await rowOf(page).waitFor({state: 'detached'}) // a cancelled download leaves In progress like a local one
  }, {fake: fake({})})

  await test('server downloads: with the server gone the row says so and offers "Download on this PC instead"', async (page) => {
    await downloads(page)
    const row = rowOf(page)
    assert.match(await row.textContent(), /Waiting for your server/)
    await row.getByRole('button', {name: 'Download on this PC instead'}).click()
    assert.deepEqual((await last(page, 'serverJobAct')).server.job, {requestId: 's1', action: 'here'})
    await row.waitFor({state: 'detached'})
  }, {fake: fake({serverDownloads: 'waiting'})})

  await test('server downloads: a server row shows the same fields as a local row with the same data, plus only "on your server"', async (page) => {
    await downloads(page)
    const rows = page.getByRole('listitem', {name: 'Speedrun marathon — Day 3 finale'})
    await rows.nth(1).waitFor()
    assert.equal(await rows.count(), 2)
    await page.waitForTimeout(300) // the pictures arrive
    const seen = await rows.evaluateAll((items) =>
      items.map((item) => ({
        text: item.textContent,
        server: /on your server/.test(item.textContent),
        pictures: item.querySelectorAll('.thumb img').length,
        buttons: [...item.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent).filter((label) => !/More actions/.test(label || '')),
      })),
    )
    const server = seen.find((row) => row.server)
    const local = seen.find((row) => !row.server)
    assert.ok(server && local, 'one row says on your server, the other does not')
    // the local fixture keeps ticking, so the figures are compared by shape (percent, done of total, speed, time left)
    const shape = (text) => text.replace('on your server', '').replace(/\d+(\.\d+)?/g, '#')
    assert.equal(shape(server.text), shape(local.text), 'the same words and the same kinds of figures')
    assert.equal(server.pictures, 1, 'the server row shows its picture')
    assert.equal(local.pictures, 1)
    assert.deepEqual(server.buttons, local.buttons, 'the same buttons')
  }, {fake: fake({serverDownloads: 'same'})})

  await test('server downloads: after the server finishes the row says "Coming to this PC" with how far', async (page) => {
    await downloads(page)
    const text = await rowOf(page).textContent()
    assert.match(text, /Coming to this PC/)
    assert.match(text, /35%/)
    assert.equal(await rowOf(page).getByRole('button', {name: 'Show in library'}).count(), 0)
  }, {fake: fake({serverDownloads: 'coming'})})

  await test('server downloads: once the file is here the row is Saved with Show in library', async (page) => {
    await downloads(page)
    const row = rowOf(page)
    assert.match(await row.textContent(), /Saved to Videos/)
    await row.getByRole('button', {name: 'Show in library'}).waitFor()
    await row.getByRole('button', {name: 'Remove'}).click()
    await sent(page, 'devicesJobDismiss')
  }, {fake: fake({serverDownloads: 'saved'})})

  await test('server history: one list, newest first, local and server records together, each with where it ran; removing asks the server', async (page) => {
    await downloads(page)
    await page.getByRole('radio', {name: /^Finished/}).click()
    assert.equal(await page.getByRole('region', {name: 'From your server and other devices'}).count(), 0, 'no separate section')
    const list = page.getByRole('list', {name: 'Download history'})
    await list.getByText('Made on the server').waitFor()
    const text = await list.textContent()
    assert.match(text, /Made on the server.*on your server/)
    assert.match(text, /From the phone.*on Pixel/)
    assert.match(text, /on this PC/, 'a local row says where it ran once the list mixes')
    assert.ok(text.indexOf('Made on the server') < text.indexOf('From the phone'), 'newest first')
    assert.equal(await list.getByText('Failed on the server').count(), 0, 'the failed one is under Failed, not Finished')
    const shown = await list.locator(':scope > li').count()
    assert.equal(Number(await page.getByRole('radio', {name: /^Finished/}).locator('.chip-count').textContent()), shown, 'the count beside Finished is what the list shows')
    assert.match(await page.locator('.lib-summary').textContent(), new RegExp(`^${shown} items`), 'and so is the summary')
    await list.getByRole('listitem', {name: 'From the phone'}).getByRole('button', {name: 'Remove'}).click()
    assert.deepEqual((await last(page, 'serverHistoryRemove')).server, {historyId: 'h2'})
    await list.getByText('From the phone').waitFor({state: 'detached'})
    await page.getByRole('radio', {name: /^Failed/}).click()
    assert.match(await page.getByRole('list', {name: 'Download history'}).textContent(), /Failed on the server.*Not available/s)
  }, {fake: {server: 'connected', serverHistory: true}})

  await test("server history: a record shows its picture and follows the media type filter like the PC's own rows", async (page) => {
    await downloads(page)
    await page.getByRole('radio', {name: /^Finished/}).click()
    const list = page.getByRole('list', {name: 'Download history'})
    await list.getByRole('listitem', {name: 'Made on the server'}).locator('img').waitFor()
    assert.equal(await list.getByRole('listitem', {name: 'From the phone'}).locator('img').count(), 0, 'no picture: the kind glyph')
    await page.getByRole('radiogroup', {name: 'Media type'}).getByRole('radio', {name: 'Audio'}).click()
    await list.getByText('From the phone').waitFor()
    assert.equal(await list.getByText('Made on the server').count(), 0, 'a video record leaves the Audio list')
  }, {fake: {server: 'connected', serverHistory: true}})

  await test('server history: This PC leaves out the other devices and the server, and the count beside Finished follows', async (page) => {
    await downloads(page)
    await page.getByRole('radio', {name: /^Finished/}).click()
    const list = page.getByRole('list', {name: 'Download history'})
    await list.getByText('From the phone').waitFor()
    const count = async () => Number(await page.getByRole('radio', {name: /^Finished/}).locator('.chip-count').textContent())
    const allCount = await count()
    await page.getByRole('radiogroup', {name: 'Devices'}).getByRole('radio', {name: 'This PC'}).click()
    await list.getByText('From the phone').waitFor({state: 'detached'})
    assert.equal(await list.getByText('Made on the server').count(), 0)
    assert.equal(await count(), await list.locator(':scope > li').count(), 'the count is what the list shows')
    assert.ok((await count()) < allCount)
    await page.getByRole('radiogroup', {name: 'Devices'}).getByRole('radio', {name: 'All devices'}).click()
    await list.getByText('From the phone').waitFor()
  }, {fake: {server: 'connected', serverHistory: true}})

  await test('server history: the error goes once the records load again', async (page) => {
    await downloads(page)
    await page.getByRole('radio', {name: /^Finished/}).click()
    await page.getByText('The server did not answer.').waitFor()
    await page.evaluate(() => window.__fake.serverSet({status: {state: 'connected', lastSyncAt: Date.now()}}))
    await page.getByRole('list', {name: 'Download history'}).getByText('From the phone').waitFor()
    await page.getByText('The server did not answer.').waitFor({state: 'detached'})
  }, {fake: {server: 'connected', serverHistory: true, serverHistoryFails: 1}})

  await test('server history: removing a local row also removes its record on the server', async (page) => {
    await downloads(page)
    await page.getByRole('radio', {name: /^Finished/}).click()
    const list = page.getByRole('list', {name: 'Download history'})
    await list.locator('.lib-row').filter({hasText: 'on this PC'}).first().getByRole('button', {name: /More actions/}).click()
    await page.getByRole('menuitem', {name: 'Remove from history'}).click()
    await sent(page, 'remove')
    await sent(page, 'serverHistoryRemove')
  }, {fake: {server: 'connected', serverHistory: true}})
}