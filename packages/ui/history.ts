// Back and forward through the pages the user visited: the mouse's back/forward side buttons and Alt+Left/Alt+Right.
// A page is the tab, the settings group, and on the Library tab its view and filter. In the Windows app the list lives here; on the
// server's web page it is the browser's own history, with an address per page (urlRoutes.ts), so Back, reload and bookmarks work.
// A video, photo or the full music player open over the page is a layer (urlRoutes.ts): Back closes it first, and on the web page it has
// its own address and history entry (switching videos adds one, like YouTube).
import {useSyncExternalStore} from 'react'
import {historyStep} from './platformWords'
import {serverMode} from './bridge'
import {getLibItem, onLibrary} from './library/libStore'
import {getLibFilter, getLibView, onLibFilter, onLibView, setLibFilter, setLibView, type LibFilter, type LibView} from './library/libNav'
import {getNav, navigate, onNav, openSettingsList, type SettingsGroup, type Tab} from './nav'
import {closeImage, getOverlay, minimizeVideo, onOverlay, openImage, openMusicVideo, openVideo} from './player/play'
import {getPlayer, onPlayer, setExpanded} from './player/playerStore'
import {layerOf, layerPath, pageOf, pathOf, sameLayer, type Layer, type RoutePage} from './urlRoutes'

// Where the page was scrolled: the panel that scrolled (a selector inside #main) and how far.
type Scroll = {pane: string; top: number}
type Page = {tab: Tab; group: SettingsGroup; listing?: boolean; view: LibView; filter: LibFilter; scroll?: Scroll}

const MAX = 50
let pages: Page[] = []
let at = -1
let pending = false

const current = (): Page => ({...getNav(), view: getLibView(), filter: getLibFilter()})
// The library view and filter only matter while the Library tab shows them.
const key = (page: Page) =>
  JSON.stringify(page.tab === 'Library' ? [page.tab, page.view, page.filter] : page.tab === 'Settings' ? [page.tab, page.group, !!page.listing] : [page.tab])

// The web page: the browser keeps the list; [at] is the index of its entry, [scrolls] where each entry was scrolled.
let browser = false
let starting = false
let applying = false
const scrolls = new Map<number, Scroll>()
const route = (page: Page): RoutePage => ({tab: page.tab, group: page.group, listing: page.listing, view: page.view, filter: page.filter})

/** A browser history entry: the page, and the layer over it with how many layer entries sit on top of the page's own ([depth]). */
type Entry = {keepfin?: number; page?: Page; layer?: Layer; depth?: number}
const entryNow = () => window.history.state as Entry | null

// ---- layers --------------------------------------------------------------------------------------------------------

function openLayer(): Layer | undefined {
  const {video, image} = getOverlay()
  // the small player is no layer: it floats over every page
  if (video && !video.mini) return {kind: video.musicVideo ? 'musicVideo' : 'video', id: video.id}
  if (image) return {kind: 'image', id: image.id}
  if (getPlayer().expanded) return {kind: 'player'}
}

/** Closes what is open over the page; false when nothing was. */
function closeLayer(): boolean {
  const {video, image} = getOverlay()
  // Back from the full player keeps the video playing in the small one
  if (video && !video.mini) minimizeVideo()
  else if (image) closeImage()
  else if (getPlayer().expanded) setExpanded(false)
  else return false
  return true
}

/** Shows [layer] (from Back, Forward or an address); the list around a video or photo is kept when it holds it. */
function showLayer(layer: Layer | undefined) {
  if (sameLayer(layer, openLayer())) return
  if (!layer) return void closeLayer()
  const {video, image} = getOverlay()
  if (layer.kind === 'player') {
    minimizeVideo()
    closeImage()
    if (getPlayer().currentId) setExpanded(true)
  } else if (layer.kind === 'musicVideo') openMusicVideo(layer.id)
  else if (layer.kind === 'video') openVideo(layer.id, video?.context.includes(layer.id) ? video.context : [layer.id])
  else openImage(layer.id, image?.context.includes(layer.id) ? image.context : [layer.id])
}

// The layer the current history entry shows; a change the app makes (open, switch, close) is compared with it.
let shownLayer: Layer | undefined
let applyingLayer = false

function layerChanged() {
  const now = openLayer()
  if (!browser || starting || applyingLayer || sameLayer(now, shownLayer)) return
  const entry = entryNow()
  const page = entry?.page ?? current()
  if (now) {
    at += 1
    scrolls.delete(at)
    window.history.pushState({keepfin: at, page, layer: now, depth: (entry?.layer ? entry.depth ?? 1 : 0) + 1} satisfies Entry, '', layerPath(now))
    reached(at)
    stepsChanged()
  } else if (entry?.layer && entry.depth) {
    // a click may close the layer before it has finished changing the page: look once it has
    queueMicrotask(leaveLayer)
  } else window.history.replaceState({keepfin: at, page} satisfies Entry, '', pathOf(route(page)))
  shownLayer = now
}

/** Closed in the app: back to the page under the layer, unless another page was chosen, which then takes the layer's entry. */
function leaveLayer() {
  const entry = entryNow()
  if (!browser || openLayer() || !entry?.layer || !entry.depth) return
  const page = current()
  if (entry.page && key(entry.page) !== key(page)) return window.history.replaceState({keepfin: at, page} satisfies Entry, '', pathOf(route(page)))
  applyingLayer = true
  window.history.go(-entry.depth)
}

/** A /watch/…, /photo/… or /playing address at start: opens once the library (or the music queue) has it, for up to 15 s. */
function openLayerWhenReady(layer: Layer) {
  const ready = () => (layer.kind === 'player' ? !!getPlayer().currentId : !!getLibItem(layer.id))
  const stops: (() => void)[] = []
  const done = () => stops.forEach((stop) => stop())
  const attempt = () => {
    if (!ready()) return
    done()
    showLayer(layer)
  }
  stops.push(onLibrary(attempt), onPlayer(attempt))
  const timer = setTimeout(done, 15_000)
  stops.push(() => clearTimeout(timer))
  attempt()
}

function recordInBrowser(page: Page) {
  if (starting || applying) return
  const entry = entryNow()
  if (entry?.page && key(entry.page) === key(page)) return
  // the page changed as its layer closed: it takes the layer's entry
  if (entry?.layer && !openLayer()) return window.history.replaceState({keepfin: at, page} satisfies Entry, '', pathOf(route(page)))
  at += 1
  scrolls.delete(at)
  window.history.pushState({keepfin: at, page}, '', pathOf(route(page)))
  reached(at)
  stepsChanged()
}

/** Shows a page the address or a history entry names. */
function show(page: RoutePage) {
  if (page.tab === 'Settings' && page.listing) return openSettingsList()
  setLibFilter(page.filter ?? 'all')
  if (page.view) setLibView(page.view)
  navigate(page.tab, page.group)
}

function popped(event: PopStateEvent) {
  const entry = event.state as Entry | null
  if (typeof entry?.keepfin !== 'number' || !entry.page) return
  restoring?.cancel()
  applying = true
  at = entry.keepfin
  stepsChanged()
  show(route(entry.page))
  applyingLayer = true
  showLayer(entry.layer)
  shownLayer = entry.layer
  applyingLayer = false
  // the stores' listeners schedule a record in a microtask; this one runs after it
  queueMicrotask(() => (applying = false))
  const scroll = scrolls.get(at)
  if (scroll) restore(scroll)
}

/**
 * Opens the first page: on the web page the one the address names (a bookmark, a reload), otherwise [startPage] ("Open Keepfin on").
 * Until then nothing is added to the browser's history.
 */
export function openFirstPage(startPage: () => void) {
  const asked = browser ? pageOf(location.pathname, location.search) : undefined
  // a video, photo or player address opens over the start page, which Back then returns to
  const layer = browser ? layerOf(location.pathname) : undefined
  if (asked) show(asked)
  else startPage()
  if (!browser) return
  queueMicrotask(() => {
    starting = false
    const page = current()
    window.history.replaceState({keepfin: at, page} satisfies Entry, '', pathOf(route(page)))
    shownLayer = undefined
    if (layer) openLayerWhenReady(layer)
  })
}

function record() {
  pending = false
  const page = current()
  if (browser) return recordInBrowser(page)
  if (at >= 0 && key(pages[at]) === key(page)) {
    pages[at] = {...page, scroll: pages[at].scroll}
    return
  }
  pages = [...pages.slice(0, at + 1), page].slice(-MAX)
  at = pages.length - 1
  stepsChanged()
}

/** A selector for the panel that scrolled: `#main` itself, or the element inside it with these classes. */
function paneOf(el: HTMLElement): string | null {
  if (el.id === 'main') return '#main'
  if (!el.closest('#main') || !el.classList.length) return null
  return '#main ' + [...el.classList].map((c) => '.' + CSS.escape(c)).join('')
}

let restoring: {cancel: () => void} | null = null

// Each scroll is kept on the page it happened on (never on one the user is leaving: a navigation not recorded yet is skipped).
function scrolled(event: Event) {
  const el = event.target
  if (restoring || pending || at < 0 || !(el instanceof HTMLElement)) return
  const pane = paneOf(el)
  if (browser) {
    if (pane && !starting && !applying) scrolls.set(at, {pane, top: el.scrollTop})
    return
  }
  if (key(pages[at]) !== key(current())) return
  if (pane) pages[at] = {...pages[at], scroll: {pane, top: el.scrollTop}}
}

/** Back on a page: scroll its panel to where it was, as soon as the page has drawn enough to get there (about a second at most). */
function restore(scroll: Scroll) {
  restoring?.cancel()
  const started = performance.now()
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('wheel', stop, true)
    window.removeEventListener('pointerdown', stop, true)
    window.removeEventListener('keydown', stop, true)
    restoring = null
  }
  // the user scrolls or clicks meanwhile: they win
  window.addEventListener('wheel', stop, true)
  window.addEventListener('pointerdown', stop, true)
  window.addEventListener('keydown', stop, true)
  restoring = {cancel: stop}
  const step = () => {
    const el = document.querySelector<HTMLElement>(scroll.pane)
    if (el) {
      el.scrollTop = scroll.top
      if (Math.abs(el.scrollTop - scroll.top) < 2) return stop()
    }
    if (performance.now() - started > 1200) return stop()
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

// One user action can change several stores at once (tab, then view): they are recorded as one page.
function schedule() {
  if (pending) return
  pending = true
  queueMicrotask(record)
}

function go(step: -1 | 1) {
  if (pending) record()
  if (browser) return window.history.go(step)
  // the Windows app: Back closes what is open over the page before it leaves the page
  if (step === -1 && closeLayer()) return
  const next = at + step
  if (next < 0 || next >= pages.length) return
  at = next
  stepsChanged()
  const page = pages[at]
  // a restore still running belongs to the page being left
  restoring?.cancel()
  setLibFilter(page.filter)
  setLibView(page.view)
  navigate(page.tab, page.group)
  if (page.scroll) restore(page.scroll)
}

export const goBack = () => go(-1)
export const goForward = () => go(1)

// The Back and Forward buttons of the top bar. The browser does not say how far its list goes on, so the furthest entry reached is kept.
let furthest = 0
const FURTHEST = 'keepfin-furthest'
function reached(entry: number) {
  furthest = entry
  // a reload keeps the browser's entries, so what lies ahead must be known again
  try {
    sessionStorage.setItem(FURTHEST, String(entry))
  } catch {
    /* Storage can be blocked: Forward is then off after a reload. */
  }
}
const reachedBefore = () => {
  try {
    return Number(sessionStorage.getItem(FURTHEST)) || 0
  } catch {
    return 0
  }
}
let steps = {back: false, forward: false}
const stepListeners = new Set<() => void>()
function stepsChanged() {
  if (browser) furthest = Math.max(furthest, at)
  const back = at > 0
  const forward = at < (browser ? furthest : pages.length - 1)
  if (back === steps.back && forward === steps.forward) return
  steps = {back, forward}
  stepListeners.forEach((listener) => listener())
}
export const useHistorySteps = () =>
  useSyncExternalStore(
    (listener) => {
      stepListeners.add(listener)
      return () => {
        stepListeners.delete(listener)
      }
    },
    () => steps,
  )
/** True when there is a page to go back to. */
export const canGoBack = () => (pending ? true : at > 0)

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** Starts recording pages and listening for the back/forward buttons; returns the cleanup. */
export function installHistory() {
  pages = [current()]
  at = 0
  furthest = 0
  const stops = [onNav(schedule), onLibView(schedule), onLibFilter(schedule), onOverlay(layerChanged), onPlayer(layerChanged)]
  if (serverMode) {
    // the browser has Back and Forward of its own (buttons, mouse side buttons, Alt+Left, the phone's back gesture)
    browser = true
    starting = true
    scrolls.clear()
    // a reload keeps the browser's entries: carry on counting from the one shown
    const shown = (window.history.state as {keepfin?: unknown} | null)?.keepfin
    at = typeof shown === 'number' ? shown : 0
    if (typeof shown === 'number') furthest = reachedBefore()
    stepsChanged()
    window.addEventListener('popstate', popped)
    window.addEventListener('scroll', scrolled, true)
    return () => {
      stops.forEach((stop) => stop())
      restoring?.cancel()
      browser = false
      window.removeEventListener('popstate', popped)
      window.removeEventListener('scroll', scrolled, true)
    }
  }
  // Mouse buttons 3 and 4 are the side buttons ("back" and "forward").
  const mouse = (event: MouseEvent) => {
    if (event.button !== 3 && event.button !== 4) return
    event.preventDefault()
    if (event.type === 'mouseup') go(event.button === 3 ? -1 : 1)
  }
  const keys = (event: KeyboardEvent) => {
    const step = historyStep(event)
    if (!step || editable(event.target)) return
    event.preventDefault()
    go(step)
  }
  window.addEventListener('mousedown', mouse)
  window.addEventListener('mouseup', mouse)
  window.addEventListener('keydown', keys)
  // scroll does not bubble: listen in the capture phase to see every panel
  window.addEventListener('scroll', scrolled, true)
  return () => {
    stops.forEach((stop) => stop())
    restoring?.cancel()
    window.removeEventListener('mousedown', mouse)
    window.removeEventListener('mouseup', mouse)
    window.removeEventListener('keydown', keys)
    window.removeEventListener('scroll', scrolled, true)
  }
}
