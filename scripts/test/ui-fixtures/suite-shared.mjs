// Spaces other people share, on the Windows app (server mode): the sidebar group, the read-only page, Keep on this PC, and offline.
// The engine's answers come from the fake bridge (SYNTHETIC); these prove what the UI sends and shows, not a real server. DEVICES_SHOTS=<folder> saves screenshots.
import {showAs} from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const shots = process.env.DEVICES_SHOTS
if (shots) fs.mkdirSync(shots, {recursive: true})
const shoot = async (page, name) => {
  if (shots) await page.screenshot({path: path.join(shots, `${name}.png`)})
}

export async function registerSharedSuite({test, sent, last, calls}) {
  const open = async (page, name) => {
    await page.getByRole('list', {name: 'Shared with you'}).getByRole('button', {name: new RegExp(name)}).click()
    await page.getByRole('heading', {name, level: 1}).waitFor()
  }
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  for (const mode of ['dark', 'light']) {
    await test(`shared (${mode}): the sidebar lists the spaces with their owners and a page shows its songs read-only`, async (page) => {
      const group = page.getByRole('list', {name: 'Shared with you'})
      await group.waitFor()
      assert.equal(await group.getByRole('listitem').count(), 2)
      assert.match(await group.textContent(), /Road trip.*from Sam/)
      assert.match(await group.textContent(), /Family videos.*from Ana/)
      await open(page, 'Road trip')
      assert.match(await page.locator('.shared-space .page-header').textContent(), /From Sam · 3 items · .*You can listen and watch/)
      const list = page.getByRole('list', {name: 'Road trip'})
      await list.getByRole('listitem').nth(2).waitFor()
      assert.equal(await list.getByRole('listitem').count(), 3)
      assert.equal(await page.getByRole('switch', {name: 'Keep on this PC'}).isChecked(), true)
      assert.match(await page.locator('.shared-keep').textContent(), /plays without the server/)
      assert.equal(await page.locator('.shared-note').count(), 0, 'online: no note')
      await shoot(page, `shared-space-${mode}`)
      assert.equal(await overflow(page), 0)
    }, {theme: mode, fake: {server: 'connected', serverShared: 'online'}})
  }

  await test('shared: nothing is shown without a shared space', async (page) => {
    await page.getByRole('navigation', {name: 'Your library'}).waitFor()
    assert.equal(await page.getByRole('list', {name: 'Shared with you'}).count(), 0)
  }, {fake: {server: 'connected'}})

  await test('shared: Keep on this PC is a switch that asks the engine; playing a shared song never asks the library to prepare it', async (page) => {
    await open(page, 'Family videos')
    const keep = page.getByRole('switch', {name: 'Keep on this PC'})
    assert.equal(await keep.isChecked(), false)
    await keep.click()
    await sent(page, 'serverSharedKeep')
    assert.deepEqual((await last(page, 'serverSharedKeep')).server.shared, {spaceId: 'sh-films', on: true})
    await page.waitForFunction(() => document.querySelector('.shared-keep')?.textContent?.includes('plays without the server'))
    const loadTried = page.waitForEvent('console', {predicate: (m) => m.text().includes('keepfin-media://shared/'), timeout: 4000}).catch(() => {})
    await page.getByRole('list', {name: 'Family videos'}).getByRole('listitem').first().getByRole('button').first().click()
    assert.equal((await calls(page, 'libraryPrepare')).length, 0)
    assert.equal((await calls(page, 'libraryPlayback')).length, 0)
    // this browser cannot open the server's shared address, so the player's load fails here by design; only that failure is dropped
    await loadTried
    await page.waitForTimeout(200)
    page.errors.splice(0, page.errors.length, ...page.errors.filter((e) => !/keepfin-media:\/\/shared\/|net::ERR_FAILED/.test(e)))
  }, {fake: {server: 'connected', serverShared: 'online'}})

  await test('shared: the song menu offers play, queue and favourites, and a favourite goes through the server', async (page) => {
    await open(page, 'Road trip')
    await page.getByRole('list', {name: 'Road trip'}).getByRole('listitem').filter({hasText: 'Harbour Lights'}).click({button: 'right'})
    const menu = page.getByRole('menu')
    assert.equal(await menu.getByRole('menuitem', {name: 'Delete file…'}).count(), 0, 'the shared space is never changed')
    assert.equal(await menu.getByRole('menuitem', {name: 'Move to…'}).count(), 0)
    await menu.getByRole('menuitem', {name: 'Add to favorites'}).click()
    await sent(page, 'serverSharedFavorite')
    assert.deepEqual((await last(page, 'serverSharedFavorite')).server.shared, {itemId: 'sh-trip-1', on: true})
  }, {fake: {server: 'connected', serverShared: 'online'}})

  await test('shared: offline the lists stay, a quiet note says what needs the server, kept songs play and the others are dimmed', async (page) => {
    await open(page, 'Road trip')
    assert.match(await page.locator('.shared-note').textContent(), /Shared spaces need the server; kept ones play offline\./)
    assert.equal(await page.locator('.song-row.is-removed').count(), 0, 'kept: nothing dimmed')
    await shoot(page, 'shared-offline-kept')
    await page.getByRole('list', {name: 'Shared with you'}).getByRole('button', {name: /Family videos/}).click()
    await page.getByRole('heading', {name: 'Family videos', level: 1}).waitFor()
    // as a list; the grid the page starts in has a test of its own below
    await showAs(page, 'Family videos', 'List')
    await page.locator('.song-row.is-removed').first().waitFor()
    assert.equal(await page.locator('.song-row.is-removed').count(), 2)
    assert.match(await page.locator('.song-row.is-removed').first().textContent(), /Needs the server/)
    await shoot(page, 'shared-offline-dimmed')
    assert.equal(await overflow(page), 0)
  }, {fake: {server: 'offline', serverShared: 'offline'}})

  await test('shared: offline, the grid the page starts in also says which files need the server', async (page) => {
    await open(page, 'Family videos')
    const cells = page.getByRole('list', {name: 'Family videos'}).getByRole('listitem')
    await cells.first().waitFor()
    assert.match((await cells.allTextContents()).join(' '), /Needs the server/)
  }, {fake: {server: 'offline', serverShared: 'offline'}})
}
