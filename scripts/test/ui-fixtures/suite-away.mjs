// Songs of a shared library that are not on this PC (spec 9.4): the row says where they are, playing one plays from the other device
// ("From <device>"), and a device that cannot be reached is named with when it was last seen. Registered by smoke-ui-flows.mjs.
// The bridge is synthetic: it proves what the renderer shows and asks for, not that a transfer happens (the node tests cover that).
import assert from 'node:assert/strict'

export async function registerAwaySuite({test}) {
  const openMusic = async (page) => {
    await page.getByRole('navigation', {name: 'Main navigation'}).getByRole('button', {name: 'Library'}).click()
    await page.getByRole('navigation', {name: 'Your library'}).getByRole('button', {name: /^Music/}).click()
  }
  const row = (page) => page.getByRole('button', {name: /^Far Song/}).locator('xpath=ancestor::div[contains(@class,"song-row")]')

  for (const [away, hint] of [
    [undefined, 'On Laptop'],
    ['offline', 'On Laptop · connect to play'],
    ['none', 'On Laptop (playing from it is off)'],
  ]) {
    await test(`away: a song that is not on this PC says "${hint}" instead of "File missing"`, async (page) => {
      await openMusic(page)
      await page.getByRole('button', {name: /^Far Song/}).waitFor()
      await row(page).getByText(hint, {exact: true}).waitFor()
      assert.equal(await row(page).getByText('File missing').count(), 0)
      // the song that really is gone keeps its own words
      assert.ok((await page.getByRole('button', {name: /^Ghost Song/}).locator('xpath=ancestor::div[contains(@class,"song-row")]').textContent()).includes('File missing'))
    }, {fake: {awayItem: true, awayDevice: away}})
  }

  await test('away: when no place is known to hold the item, the row says File missing', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('File missing', {exact: true}).waitFor()
    assert.equal(await row(page).getByText(/^On Laptop/).count(), 0, 'a device that merely allows playing is not named as the holder')
  }, {fake: {awayItem: true, awayHolder: 'nobody'}})

  await test('away: playing it asks the engine, plays, and the player says "From Laptop"', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).click()
    // the next song in the queue is prepared too, so this one is not always the last call
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'libraryPrepare' && c.id === 'a-far'))
    const bar = page.getByRole('region', {name: 'Now playing'})
    await bar.getByText('Far Artist · From Laptop', {exact: true}).waitFor()
  }, {fake: {awayItem: true}})

  await test('away: when the device is not reachable the player says who and when it was last seen', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).click()
    const bar = page.getByRole('region', {name: 'Now playing'})
    await bar.getByText(/^Laptop is not reachable\. It was last seen /).waitFor()
    assert.equal(await bar.getByText(/From Laptop/).count(), 0)
  }, {fake: {awayItem: true, awayDevice: 'offline'}})

  await test('away: with no device that lets this one play files, the answer is plain', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).click()
    const bar = page.getByRole('region', {name: 'Now playing'})
    await bar.getByText(/This is not on this PC/).waitFor()
  }, {fake: {awayItem: true, awayDevice: 'none'}})

  const menuLabels = async (page, name) => {
    await page.getByRole('button', {name}).click({button: 'right'})
    const items = page.getByRole('menu', {name: 'Item actions'}).getByRole('menuitem')
    return {items, labels: (await items.allTextContents()).map((text) => text.trim())}
  }

  await test('away: the item menu has the same place actions as every state, greyed with the reason when they cannot work', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On Laptop', {exact: true}).waitFor()
    const {items, labels} = await menuLabels(page, /^Far Song/)
    const names = labels.map((text) => text.replace(/(It is not on this PC\.|Playing from|Without a server|Only files on your server).*$/, '').trim())
    assert.deepEqual(names.slice(0, 5), ['Play', 'Keep on this PC', 'Get it on this PC', 'Remove from this PC', 'Where is it?'])
    assert.ok(labels.some((text) => text.startsWith('Delete')), 'Delete is there too')
    // each greyed one says why: this PC has no file to remove, and without a server nothing comes here or leaves by itself
    for (const [name, why] of [['Remove from this PC', /It is not on this PC/], ['Keep on this PC', /Without a server, nothing is removed from this PC by itself/], ['Get it on this PC', /Only files on your server can be brought here/]]) {
      const entry = items.filter({hasText: name})
      assert.equal(await entry.isDisabled(), true, `${name} is greyed`)
      assert.match(await entry.textContent(), why)
    }
  }, {fake: {awayItem: true}})

  await test('away: Get it on this PC asks the engine for that item and the item is asked about again', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server', {exact: true}).waitFor()
    await menuLabels(page, /^Far Song/)
    await page.getByRole('menuitem', {name: /^Get it on this PC/}).click()
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'serverItemGet' && c.server.items[0] === 'a-far'))
  }, {fake: {awayItem: true, awayServer: 'on'}})

  await test('away: with several items selected that are not on this PC, Delete file, Get and Keep act on all of them', async (page) => {
    await openMusic(page)
    for (const name of ['Far Song', 'Farther Song']) await page.getByRole('button', {name: new RegExp(`^${name}`)}).locator('xpath=ancestor::div[contains(@class,"song-row")]').getByText('On your server', {exact: true}).waitFor()
    await page.getByRole('button', {name: 'Select', exact: true}).click()
    await page.getByRole('button', {name: /^Far Song/}).click()
    await page.getByRole('button', {name: /^Farther Song/}).click()
    const open = () => page.getByRole('button', {name: /^Far Song/}).click({button: 'right'})
    const asked = (op) => page.evaluate((op) => window.__calls.filter((c) => c.op === op), op)
    await open()
    await page.getByRole('menuitem', {name: /^Get them on this PC/}).click()
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'serverItemGet'))
    assert.deepEqual((await asked('serverItemGet')).flatMap((c) => c.server.items).sort(), ['a-far', 'a-far2'])
    for (const name of ['Far Song', 'Farther Song']) await page.getByRole('button', {name: new RegExp(`^${name}`)}).locator('xpath=ancestor::div[contains(@class,"song-row")]').getByText('On your server', {exact: true}).waitFor()
    await open()
    await page.getByRole('menuitem', {name: /^Keep on this PC/}).click()
    await page.waitForFunction(() => window.__calls.filter((c) => c.op === 'serverAlwaysSet').length === 2)
    assert.deepEqual((await asked('serverAlwaysSet')).map((c) => c.server.always.id).sort(), ['a-far', 'a-far2'])
    await open()
    assert.equal(await page.getByRole('menuitem', {name: 'Where is it?'}).count(), 0, 'one file at a time')
    await page.getByRole('menuitem', {name: 'Delete file…'}).click()
    await page.getByRole('dialog', {name: 'Delete 2 files from disk?'}).waitFor()
  }, {fake: {awayItem: 2, awayServer: 'on', server: 'connected'}})

  await test('place: an item on your server says "On your server"; off, it says to connect; coming, it shows the percent', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server', {exact: true}).waitFor()
    assert.equal(await row(page).getByText('File missing').count(), 0)
  }, {fake: {awayItem: true, awayServer: 'on'}})
  await test('place: server off says connect to play', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server · connect to play', {exact: true}).waitFor()
  }, {fake: {awayItem: true, awayServer: 'off'}})
  await test('place: a row that is showing asks again when the places change (the server goes off, then the file starts coming)', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server', {exact: true}).waitFor()
    await page.evaluate(() => window.__fake.placesMove({awayServer: 'off'}))
    await row(page).getByText('On your server · connect to play', {exact: true}).waitFor()
    await page.evaluate(() => window.__fake.placesMove({awayServer: 'coming'}))
    await row(page).getByText('Coming to this PC · 35%', {exact: true}).waitFor()
  }, {fake: {awayItem: true, awayServer: 'on'}})
  await test('place: a file coming here shows the percent', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('Coming to this PC · 35%', {exact: true}).waitFor()
  }, {fake: {awayItem: true, awayServer: 'coming'}})

  await test('place: Keep on this PC asks the server keep for the item, and a kept item offers Stop keeping', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server', {exact: true}).waitFor()
    await menuLabels(page, /^Far Song/)
    await page.getByRole('menuitem', {name: /^Keep on this PC/}).click()
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'serverAlwaysSet' && c.server.always.id === 'a-far' && c.server.always.on === true))
  }, {fake: {awayItem: true, awayServer: 'on', server: 'connected'}})
  const hereChip = (page) => page.getByRole('group', {name: 'Filter by place'}).getByRole('button', {name: 'On this PC'})
  await test('place: On this PC lists only the songs whose file is here, and turns off again', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await hereChip(page).click()
    assert.equal(await hereChip(page).getAttribute('aria-pressed'), 'true')
    await page.getByRole('button', {name: /^Far Song/}).waitFor({state: 'detached'})
    await page.getByRole('button', {name: /^Glass Harbour/}).first().waitFor()
    await hereChip(page).click()
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    // it belongs to the song list: the other tabs do not show it
    await page.getByRole('tab', {name: /^Albums/}).click()
    await hereChip(page).waitFor({state: 'detached'})
  }, {fake: {awayItem: true, awayServer: 'on', server: 'connected'}})
  await test('place: On this PC with nothing here says so, and Show everything brings the list back', async (page) => {
    await openMusic(page)
    await page.getByRole('searchbox', {name: /Filter Music/}).fill('Far Song')
    await hereChip(page).click()
    await page.getByText('Nothing on this PC', {exact: true}).waitFor()
    await page.getByRole('button', {name: 'Show everything'}).click()
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
  }, {fake: {awayItem: true, awayServer: 'on', server: 'connected'}})
  await test('place: without a server there is no On this PC filter', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    assert.equal(await hereChip(page).count(), 0)
  }, {fake: {awayItem: true}})

  await test('place: a kept item offers Stop keeping on this PC', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await row(page).getByText('On your server', {exact: true}).waitFor()
    const {labels} = await menuLabels(page, /^Far Song/)
    assert.ok(labels.some((text) => text.startsWith('Stop keeping on this PC')))
  }, {fake: {awayItem: true, awayServer: 'kept'}})

  await test('place: Where is it? lists this PC is not there but your server is', async (page) => {
    await openMusic(page)
    await page.getByRole('button', {name: /^Far Song/}).waitFor()
    await menuLabels(page, /^Far Song/)
    await page.getByRole('menuitem', {name: 'Where is it?'}).click()
    const dialog = page.getByRole('dialog', {name: 'Where is it?'})
    await dialog.getByRole('list', {name: 'Places that hold this file'}).getByText('Your server').waitFor()
  }, {fake: {awayItem: true, awayServer: 'on'}})

  await test('place: a file that is here and alone with no room on the server says so; one on the server says nothing extra', async (page) => {
    await openMusic(page)
    const songRow = page.getByRole('button', {name: /^Glass Harbour/}).first().locator('xpath=ancestor::div[contains(@class,"song-row")]')
    await songRow.getByText('Only on this PC · no room on the server').waitFor()
  }, {fake: {placeHere: 'noRoom'}})
  await test('place: Remove from this PC on a file that is here and held by the server asks the engine', async (page) => {
    await openMusic(page)
    const target = page.getByRole('button', {name: /^Glass Harbour/}).first()
    await target.waitFor()
    await page.waitForTimeout(150)
    await menuLabels(page, /^Glass Harbour/)
    await page.getByRole('menuitem', {name: /^Remove from this PC/}).click()
    await page.waitForFunction(() => window.__calls.some((c) => c.op === 'serverItemRemove'))
  }, {fake: {placeHere: 'server', server: 'connected'}})
}
