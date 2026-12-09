// Where the small player sits: one of the four corners of the window and a width (16:9). Remembered between sessions.
import {useSyncExternalStore} from 'react'
import {readPreference, savePreference} from '../prefs'

export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export type MiniPlace = {corner: Corner; width: number}

export const MINI_MIN = 240
export const MINI_MAX = 640
/** The gap between the small player and the window's edge, in the page's own pixels. */
export const MINI_GAP = 16
const key = 'keepfin-mini-player'

export const clampWidth = (width: number, room = Infinity) => Math.round(Math.max(MINI_MIN, Math.min(MINI_MAX, width, Math.max(MINI_MIN, room))))

/** The corner nearest to a point (the middle of the dropped player), in the window's size. */
export function nearestCorner(x: number, y: number, width: number, height: number): Corner {
  return `${y < height / 2 ? 't' : 'b'}${x < width / 2 ? 'l' : 'r'}` as Corner
}

const valid = (value: unknown) => {
  const place = value as Partial<MiniPlace> | null
  return !!place && ['tl', 'tr', 'bl', 'br'].includes(place.corner as string) && typeof place.width === 'number'
}
let place: MiniPlace = (() => {
  const saved = readPreference<MiniPlace>(key, {corner: 'br', width: 360}, valid)
  return {corner: saved.corner, width: clampWidth(saved.width)}
})()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useMiniPlace = () => useSyncExternalStore(subscribe, () => place)
export function setMiniPlace(change: Partial<MiniPlace>) {
  place = {...place, ...change, width: clampWidth(change.width ?? place.width)}
  savePreference(key, place)
  listeners.forEach((listener) => listener())
}
