// The window's own frame: Keepfin draws the title bar itself (packages/ui/shell/AppBar.tsx), so the window's buttons lie on it in the
// theme's colours. Where the window was, its size and those colours are kept, so the next start opens the same way without a flash.
import {readFileSync} from 'node:fs'
import fs from 'node:fs/promises'
import type {BrowserWindow, BrowserWindowConstructorOptions, Rectangle} from 'electron'
import type {WindowLook} from '../../packages/shared/contracts.js'

export type FrameState = {bounds?: Rectangle; maximized?: boolean; look: WindowLook}

export const START_LOOK: WindowLook = {floor: '#0a0b0e', text: '#a5adbd', dark: true, height: 52}
const DEFAULT_SIZE = {width: 1320, height: 860}
const HEX = /^#[0-9a-f]{6}$/i
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)

/** What a page may ask for; anything else is refused. */
export function readLook(raw: unknown): WindowLook | undefined {
  const look = raw as Partial<WindowLook> | null | undefined
  if (!look || typeof look.floor !== 'string' || typeof look.text !== 'string' || !HEX.test(look.floor) || !HEX.test(look.text)) return undefined
  if (!whole(look.height) || look.height < 30 || look.height > 100) return undefined
  return {floor: look.floor, text: look.text, dark: look.dark !== false, height: look.height}
}

export function readFrame(text: string | undefined): FrameState {
  try {
    const raw = JSON.parse(text ?? '') as Partial<FrameState>
    const b = raw.bounds
    const bounds = b && whole(b.x) && whole(b.y) && whole(b.width) && whole(b.height) && b.width > 0 && b.height > 0 ? {x: b.x, y: b.y, width: b.width, height: b.height} : undefined
    return {bounds, maximized: raw.maximized === true, look: readLook(raw.look) ?? START_LOOK}
  } catch {
    return {look: START_LOOK}
  }
}

/** The saved place, when enough of it is still on a screen (one may have been unplugged) to be found and dragged. */
export function placeOn(bounds: Rectangle | undefined, screens: readonly Rectangle[]): Partial<Rectangle> {
  if (!bounds) return DEFAULT_SIZE
  const seen = screens.some((area) => {
    const wide = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    return wide >= 200 && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 60
  })
  return seen ? bounds : {width: bounds.width, height: bounds.height}
}

export function frameOptions(platform: NodeJS.Platform, look: WindowLook): BrowserWindowConstructorOptions {
  if (platform === 'darwin') return {titleBarStyle: 'hidden', trafficLightPosition: lights(look), backgroundColor: look.floor}
  return {titleBarStyle: 'hidden', titleBarOverlay: overlay(look), backgroundColor: look.floor}
}
const overlay = (look: WindowLook) => ({color: look.floor, symbolColor: look.text, height: look.height - 1})
/** The Mac's three buttons, in the middle of the bar. */
const lights = (look: WindowLook) => ({x: 16, y: Math.round(look.height / 2) - 7})

/** Puts the window exactly where it was: on a scaled screen the system gives a few pixels more than it is asked for. */
function settle(window: BrowserWindow, wanted: Rectangle | undefined) {
  if (!wanted) return
  window.setBounds(wanted)
  const got = window.getBounds()
  if (got.width !== wanted.width || got.height !== wanted.height) window.setBounds({...wanted, width: 2 * wanted.width - got.width, height: 2 * wanted.height - got.height})
}

/** Keeps the window's place and colours; `file` is written a moment after the last change and when the window closes. */
export function keepFrame(window: BrowserWindow, start: FrameState, place: Partial<Rectangle>, file: string, platform: NodeJS.Platform) {
  if (place.x !== undefined) settle(window, start.bounds)
  let state = start
  let timer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(timer)
    timer = undefined
    void fs.writeFile(file, JSON.stringify(state)).catch(() => {})
  }
  const later = () => {
    timer ??= setTimeout(save, 800)
  }
  const moved = () => {
    if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return
    state = {...state, maximized: window.isMaximized(), bounds: window.getNormalBounds()}
    later()
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize'] as const) window.on(event as 'resize', moved)
  window.on('close', () => timer && save())
  return {
    setLook(look: WindowLook) {
      if (JSON.stringify(look) === JSON.stringify(state.look) || window.isDestroyed()) return
      state = {...state, look}
      window.setBackgroundColor(look.floor)
      if (platform === 'darwin') window.setWindowButtonPosition(lights(look))
      else window.setTitleBarOverlay(overlay(look))
      later()
    },
  }
}

export const readFrameFile = (file: string): FrameState => {
  try {
    return readFrame(readFileSync(file, 'utf8'))
  } catch {
    return readFrame(undefined)
  }
}
