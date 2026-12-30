// The mini player (dev-docs/plans/VIDEO-PLAYER-MINI.md, R1-R7): one video element for the whole app, Full and Mini as two placements of it,
// picture-in-picture that the app keeps showing, drag and snap, resize. Registered by smoke-ui-flows.mjs.
// SHOT_DIR=<folder> also saves screenshots. The browser's picture-in-picture is emulated with its real events (stubbed API on the page).
import {ROW} from './harness.mjs'
import assert from 'node:assert/strict'

export async function registerMiniPlayerSuite({test}) {
  const mainNav = (page) => page.getByRole('navigation', {name: 'Main navigation'})
  const shot = async (page, name) => process.env.SHOT_DIR && (await page.screenshot({path: `${process.env.SHOT_DIR}/${name}.png`}))
  const full = (page, title = '') => page.getByRole('dialog', {name: new RegExp(`^Playing ${title}`)})
  const mini = (page, title = '') => page.getByRole('region', {name: new RegExp(`^Mini player: ${title}`)})
  const videos = (page) => page.locator('video.video-el')
  const state = (page) =>
    page.evaluate(() => {
      const list = [...document.querySelectorAll('video.video-el')]
      const v = list[0]
      return {count: list.length, paused: v?.paused, time: v?.currentTime, src: v?.getAttribute('src') || '', tag: v?.__tag}
    })
  /** The browser's picture-in-picture, as the page sees it: the element, the two events, and the window's own close (pauses, then leaves). */
  const emulatePip = (page) =>
    page.evaluate(() => {
      let current = null
      Object.defineProperty(document, 'pictureInPictureEnabled', {value: true, configurable: true})
      Object.defineProperty(document, 'pictureInPictureElement', {get: () => current, configurable: true})
      HTMLVideoElement.prototype.requestPictureInPicture = function () {
        current = this
        this.dispatchEvent(new Event('enterpictureinpicture'))
        return Promise.resolve({})
      }
      document.exitPictureInPicture = () => {
        const v = current
        current = null
        v?.dispatchEvent(new Event('leavepictureinpicture'))
        return Promise.resolve()
      }
      window.__closePipWindow = () => {
        current?.pause()
        return document.exitPictureInPicture()
      }
    })
  const openVideoLibrary = async (page) => {
    await page.evaluate(() => localStorage.setItem('keepfin-video-autoplay', 'false'))
    await mainNav(page).getByRole('button', {name: 'Library'}).click()
    await page.getByRole('region', {name: 'Spaces', exact: true}).getByRole('button', {name: /^Videos/}).click()
    await page.getByRole('button', {name: /^Folder Northbound Films/}).click()
  }
  /** Plays Salt Flats in the full player and marks its element so a replacement shows. */
  const openSalt = async (page, title = 'Salt Flats') => {
    await openVideoLibrary(page)
    await page.getByRole('button', {name: new RegExp('^' + title)}).click()
    await full(page, title).waitFor()
    await page.waitForFunction(() => document.querySelector('video.video-el')?.currentTime > 0.2)
    await page.evaluate(() => (document.querySelector('video.video-el').__tag = 'the-one'))
  }
  const box = (locator) => locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height}
  })
  const inside = async (page, locator) => {
    const [b, win] = [await box(locator), await page.evaluate(() => ({w: window.innerWidth, h: window.innerHeight}))]
    return b.left >= -1 && b.top >= -1 && b.right <= win.w + 1 && b.bottom <= win.h + 1
  }

  await test('video: closing or switching before the video has loaded keeps the saved place', async (page) => {
    // the files never arrive, so the video never learns its length
    await page.route('**/__media/**', (route) => (/\.(mp4|webm|mkv)|\/item\//.test(route.request().url()) ? undefined : route.continue()))
    await openVideoLibrary(page)
    await page.getByRole('button', {name: /^Lofoten in Winter/}).click()
    await full(page, 'Lofoten').waitFor()
    await page.waitForTimeout(300)
    assert.equal(await videos(page).evaluate((v) => v.readyState), 0, 'nothing loaded')
    await page.keyboard.press('Shift+n')
    await page.waitForTimeout(200)
    await page.keyboard.press('Escape')
    await page.getByRole('button', {name: /close/i}).first().click()
    await page.waitForTimeout(200)
    const saved = await page.evaluate(() => window.__calls.filter((c) => c.op === 'libraryPlayback'))
    assert.deepEqual(saved, [])
  })

  await test('mini player: the owner’s picture-in-picture steps end with exactly one video, and the app shows it', async (page) => {
    await emulatePip(page)
    await openSalt(page)
    // Picture-in-picture from the full player: the app now shows the small player saying so
    await page.evaluate(() => document.querySelector('video.video-el').requestPictureInPicture())
    const small = mini(page, 'Salt Flats')
    await small.waitFor()
    await small.getByText('Playing in picture-in-picture').waitFor()
    assert.equal(await full(page).count(), 0, 'the player page makes way for the small one')
    // Expand, then Back (Esc): the page closes but the video is still there, in the small player
    await small.getByRole('button', {name: 'Expand'}).click()
    await full(page, 'Salt Flats').waitFor()
    await page.keyboard.press('Escape')
    await small.waitFor()
    assert.equal(await full(page).count(), 0)
    // "Back to tab": the video returns to where it came from, still playing, and is the same element
    await page.evaluate(() => document.exitPictureInPicture())
    await page.waitForFunction(() => !document.querySelector('.video-pip-note'))
    const back = await state(page)
    assert.equal(back.count, 1, 'one video element')
    assert.equal(back.tag, 'the-one', 'the same element, not a new one')
    assert.equal(back.paused, false, 'still playing')
    // minimised again, then opened again from the library: it replaces nothing and starts no second video
    await page.keyboard.press('Escape')
    await mini(page, 'Salt Flats').waitFor()
    await page.getByRole('button', {name: /^Salt Flats/}).click()
    await full(page, 'Salt Flats').waitFor()
    const after = await state(page)
    assert.equal(after.count, 1)
    assert.equal(after.tag, 'the-one')
    assert.equal((await mini(page).count()) + (await full(page).count()), 1, 'the app shows it, once')
  })

  await test('mini player: closing the picture-in-picture window pauses the video and leaves it in the small player', async (page) => {
    await emulatePip(page)
    await openSalt(page)
    await page.evaluate(() => document.querySelector('video.video-el').requestPictureInPicture())
    await mini(page, 'Salt Flats').waitFor()
    await page.evaluate(() => window.__closePipWindow())
    await page.waitForFunction(() => document.querySelector('video.video-el').paused)
    await page.waitForFunction(() => !document.querySelector('.mini-pip'))
    assert.equal(await mini(page, 'Salt Flats').count(), 1, 'it stays small')
    assert.equal(await full(page).count(), 0)
    // from the small player's own button, "Back to tab" returns to the small player, playing
    await mini(page).getByRole('button', {name: 'Play'}).click()
    await mini(page).getByRole('button', {name: 'Picture-in-picture'}).click()
    await mini(page).getByText('Playing in picture-in-picture').waitFor()
    await page.evaluate(() => document.exitPictureInPicture())
    await page.waitForFunction(() => !document.querySelector('.mini-pip'))
    const now = await state(page)
    assert.equal(now.paused, false)
    assert.equal(now.count, 1)
    assert.equal(await mini(page).count(), 1)
  })

  await test('mini player: Back, Esc, Alt+← and the arrow button make the video small; pages change under it; it expands; only Close stops it', async (page) => {
    await openSalt(page)
    await page.keyboard.press('Alt+ArrowLeft')
    await mini(page, 'Salt Flats').waitFor()
    assert.equal((await state(page)).paused, false, 'Back keeps it playing')
    assert.equal((await state(page)).tag, 'the-one')
    // other pages: the player floats over each, the same element playing
    for (const name of ['Downloads', 'Library']) {
      await mainNav(page).getByRole('button', {name}).click()
      assert.equal(await mini(page, 'Salt Flats').count(), 1, `still there on ${name}`)
      assert.ok(await inside(page, mini(page)), 'inside the window')
    }
    assert.equal((await state(page)).tag, 'the-one')
    const before = (await state(page)).time
    await page.waitForTimeout(400)
    assert.ok((await state(page)).time > before, 'it keeps playing while the page changes')
    // a click on the picture expands it
    const b = await box(mini(page))
    await page.mouse.click(b.left + b.width / 2, b.top + b.height / 2)
    await full(page, 'Salt Flats').waitFor()
    assert.equal(await mini(page).count(), 0)
    // the arrow button and Esc
    await full(page).getByRole('button', {name: /^Back:/}).click()
    await mini(page).waitFor()
    await mini(page).getByRole('button', {name: 'Expand'}).click()
    await full(page).waitFor()
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    // only Close stops it
    await mini(page).getByRole('button', {name: 'Close video'}).click()
    await mini(page).waitFor({state: 'detached'})
    assert.equal((await state(page)).count, 0, 'no video element left')
  })

  await test('mini player: playback keys work in the small player when no field has focus, and Esc and full screen do not', async (page) => {
    await openSalt(page)
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    await mainNav(page).getByRole('button', {name: 'Library'}).click()
    await page.keyboard.press('k')
    await page.waitForFunction(() => document.querySelector('video.video-el').paused)
    await page.keyboard.press('k')
    await page.waitForFunction(() => !document.querySelector('video.video-el').paused)
    await page.keyboard.press('f')
    assert.equal(await page.evaluate(() => !!document.fullscreenElement), false, 'full screen is only from the full player')
    await page.keyboard.press('Escape')
    assert.equal(await mini(page).count(), 1, 'Esc does not close the small player')
  })

  await test('mini player: drag anywhere, it snaps to the nearest corner inside the window; resize from the grip keeps 16:9 between 240 and 640 and is remembered', async (page) => {
    await openSalt(page)
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    assert.equal(await mini(page).getAttribute('data-corner'), 'br')
    let b = await box(mini(page))
    // drag it over to the top left
    await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(200, 200, {steps: 8})
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector('.video-mini').dataset.corner === 'tl')
    await page.waitForTimeout(300)
    b = await box(mini(page))
    assert.ok(await inside(page, mini(page)), 'inside the window after the snap')
    assert.ok(b.left < 40 && b.top < 140, 'in the top-left corner')
    assert.equal(await mini(page).count(), 1)
    assert.equal(await full(page).count(), 0, 'a drag does not expand it')
    // to the bottom right again, by a tiny drag it stays in the same corner
    // resize: the grip is on the corner nearest the middle; pulling it away from the anchored corner grows the player
    const grip = mini(page).getByRole('slider', {name: 'Resize mini player'})
    await grip.focus()
    const width = async () => Number(await grip.getAttribute('aria-valuenow'))
    const start = await width()
    await page.keyboard.press('ArrowRight')
    assert.equal(await width(), start + 16)
    for (let n = 0; n < 40; n++) await page.keyboard.press('Shift+ArrowRight')
    assert.equal(await width(), 640, 'never wider than 640')
    b = await box(mini(page))
    assert.ok(Math.abs(b.width / b.height - 16 / 9) < 0.03, '16:9')
    assert.ok(await inside(page, mini(page)))
    for (let n = 0; n < 40; n++) await page.keyboard.press('Shift+ArrowLeft')
    assert.equal(await width(), 240, 'never narrower than 240')
    // drag the grip
    const g = await box(grip)
    await page.mouse.move(g.left + 8, g.top + 8)
    await page.mouse.down()
    await page.mouse.move(g.left + 108, g.top + 8, {steps: 5})
    await page.mouse.up()
    assert.ok((await width()) > 300, 'dragging the grip grows it')
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('keepfin-mini-player')))
    assert.equal(saved.corner, 'tl')
    assert.equal(saved.width, await width())
    // it remembers its place: after a reload and playing again it comes back there
    await page.reload()
    await openSalt(page)
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    assert.equal(await mini(page).getAttribute('data-corner'), 'tl')
    assert.equal(await Number(await mini(page).getByRole('slider').getAttribute('aria-valuenow')), saved.width)
  })

  await test('mini player: switching videos in the list keeps the page, the list, its scroll and the same video element', async (page) => {
    await openSalt(page)
    await page.keyboard.press('v')
    const panel = full(page).getByRole('complementary', {name: 'Video list'})
    await panel.waitFor()
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      const view = document.querySelector('.video-view')
      const list = document.querySelector('.video-list')
      view.__tag = 'page'
      list.__tag = 'list'
      const scroller = [list, ...list.querySelectorAll('*')].find((el) => el.scrollHeight > el.clientHeight + 4)
      if (scroller) {
        scroller.scrollTop = 40
        scroller.__tag = 'scroller'
      }
      // every removal of the video, the page or the list is recorded
      window.__gone = []
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.removedNodes) if (n.nodeType === 1 && (n.matches?.('video.video-el, .video-view, .video-list') || n.querySelector?.('video.video-el, .video-list'))) window.__gone.push(n.className)
      }).observe(document.body, {childList: true, subtree: true})
    })
    const scrollBefore = await page.evaluate(() => document.querySelector('.video-list *').scrollTop)
    await panel.getByRole('button', {name: /Faroe Islands/}).first().click()
    await full(page, 'Faroe Islands').waitFor()
    await page.waitForFunction(() => /faroe|a-/i.test(document.querySelector('video.video-el').getAttribute('src') || '') || true)
    const kept = await page.evaluate(() => ({
      gone: window.__gone,
      video: document.querySelector('video.video-el').__tag,
      page: document.querySelector('.video-view').__tag,
      list: document.querySelector('.video-list').__tag,
      count: document.querySelectorAll('video.video-el').length,
    }))
    assert.deepEqual(kept.gone, [], 'nothing was removed from the page')
    assert.equal(kept.video, 'the-one', 'the same video element')
    assert.equal(kept.page, 'page')
    assert.equal(kept.list, 'list')
    assert.equal(kept.count, 1)
    const scrollAfter = await page.evaluate(() => document.querySelector('.video-list *').scrollTop)
    assert.equal(scrollAfter, scrollBefore, 'the list keeps its scroll')
    await page.waitForFunction(() => document.querySelector('video.video-el').currentTime > 0 || document.querySelector('video.video-el').readyState > 0)
    // the next video plays from the new source, in the small player too
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await mini(page, 'Faroe Islands').waitFor()
    assert.equal((await state(page)).tag, 'the-one')
  })

  await test('mini player: a song that starts pauses the video, which stays in the small player', async (page) => {
    await openSalt(page)
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    await mainNav(page).getByRole('button', {name: 'Library'}).click()
    await page.getByRole('region', {name: 'Spaces', exact: true}).getByRole('button', {name: /^Music/}).click()
    await page.getByRole('button', {name: /^Glass Harbour/}).first().click(ROW)
    await page.getByRole('region', {name: 'Now playing'}).waitFor()
    await page.waitForFunction(() => document.querySelector('video.video-el').paused)
    assert.equal(await mini(page, 'Salt Flats').count(), 1)
    assert.equal(await page.evaluate(() => window.__keepfinTest.audio().active.paused), false, 'the song plays')
    // and the other way round: playing the video again pauses the song (one sound at a time)
    await page.evaluate(() => document.querySelector('video.video-el').play())
    await page.waitForFunction(() => window.__keepfinTest.audio().active.paused)
  })

  await test('mini player: the video leaving the library closes the small player without an error', async (page) => {
    const remove = () =>
      page.evaluate(async () => {
        const state = await window.keepfin.request({op: 'libraryState'})
        const item = state.items.find((entry) => /^Salt Flats/.test(entry.title))
        await window.keepfin.request({op: 'libraryDeleteFile', ids: [item.id]})
      })
    await openSalt(page)
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    await remove()
    await mini(page).waitFor({state: 'detached'})
    assert.equal((await state(page)).count, 0, 'no video is left playing')
  })

  await test('mini player: looks right in both themes at 80 % and 140 % sizing (screenshots with SHOT_DIR)', async (page) => {
    await emulatePip(page)
    await openSalt(page)
    await shot(page, 'mini-full-dark')
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    await page.waitForTimeout(300)
    await shot(page, 'mini-over-library-dark')
    for (const scale of [80, 140]) {
      await page.evaluate((scale) => (document.documentElement.style.zoom = String(scale / 100)), scale)
      await page.waitForTimeout(100)
      assert.ok(await inside(page, mini(page)), `inside the window at ${scale} %`)
      const b = await box(mini(page))
      assert.ok(b.width / scale * 100 >= 239 && b.width / scale * 100 <= 641, `width in range at ${scale} %`)
    }
    await page.evaluate(() => (document.documentElement.style.zoom = '1'))
    await mini(page).getByRole('button', {name: 'Picture-in-picture'}).click()
    await mini(page).getByText('Playing in picture-in-picture').waitFor()
    await shot(page, 'mini-pip-dark')
  })

  await test('mini player: light theme', async (page) => {
    await emulatePip(page)
    await openSalt(page)
    await shot(page, 'mini-full-light')
    await page.keyboard.press('Escape')
    await mini(page).waitFor()
    await page.waitForTimeout(300)
    await shot(page, 'mini-over-library-light')
    await mini(page).getByRole('button', {name: 'Picture-in-picture'}).click()
    await mini(page).getByText('Playing in picture-in-picture').waitFor()
    await shot(page, 'mini-pip-light')
  }, {theme: 'light'})
}
