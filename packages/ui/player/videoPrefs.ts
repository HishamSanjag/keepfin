// The video player's remembered choices. One small store so the player and Settings (Library & playback) always agree.
// Each value keeps its own storage key; the Autoplay key is the one the player has always used.
import {useSyncExternalStore} from 'react'
import {readPreference, savePreference} from '../prefs'

export type ListStyle = 'panel' | 'shelf'
export type ListSections = {thisList: boolean; continue: boolean; sameChannel: boolean; recent: boolean}

export type VideoPrefs = {
  listStyle: ListStyle
  listOpen: boolean
  panelWidth: number
  /** How solid the panel and the shelf are, 0.6 (see-through) to 0.95. */
  panelOpacity: number
  listSections: ListSections
  showFrameControls: boolean
  frameStepKeysWhilePlaying: boolean
  autoplay: boolean
}

export const PANEL_MIN = 260
export const PANEL_MAX = 560
export const PANEL_DEFAULT = 340
export const OPACITY_MIN = 0.6
export const OPACITY_MAX = 0.95

export const autoplayKey = 'keepfin-video-autoplay'
const keys: Record<keyof VideoPrefs, string> = {
  listStyle: 'keepfin-video-list-style',
  listOpen: 'keepfin-video-list-open',
  panelWidth: 'keepfin-video-panel-width',
  panelOpacity: 'keepfin-video-panel-opacity',
  listSections: 'keepfin-video-list-sections',
  showFrameControls: 'keepfin-video-frame-controls',
  frameStepKeysWhilePlaying: 'keepfin-video-frame-keys-playing',
  autoplay: autoplayKey,
}

export const allSections: ListSections = {thisList: true, continue: true, sameChannel: true, recent: true}

const isBool = (value: unknown) => typeof value === 'boolean'
const isNumber = (min: number, max: number) => (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const isSections = (value: unknown) => !!value && typeof value === 'object' && Object.keys(allSections).every((key) => isBool((value as Record<string, unknown>)[key]))

/** A stored opacity, kept inside the range the slider offers. */
export const clampOpacity = (value: number) => Math.round(Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Number.isFinite(value) ? value : 0.85)) * 100) / 100

function load(): VideoPrefs {
  return {
    listStyle: readPreference<ListStyle>(keys.listStyle, 'panel', (v) => v === 'panel' || v === 'shelf'),
    listOpen: readPreference(keys.listOpen, false, isBool),
    panelWidth: readPreference(keys.panelWidth, PANEL_DEFAULT, isNumber(PANEL_MIN, PANEL_MAX)),
    panelOpacity: readPreference(keys.panelOpacity, 0.85, isNumber(OPACITY_MIN, OPACITY_MAX)),
    listSections: readPreference<ListSections>(keys.listSections, allSections, isSections),
    showFrameControls: readPreference(keys.showFrameControls, false, isBool),
    frameStepKeysWhilePlaying: readPreference(keys.frameStepKeysWhilePlaying, true, isBool),
    autoplay: readPreference(autoplayKey, true, isBool),
  }
}

let state: VideoPrefs | undefined
const listeners = new Set<() => void>()
const current = () => (state ??= load())

export const getVideoPrefs = current
export function setVideoPref<K extends keyof VideoPrefs>(key: K, value: VideoPrefs[K]) {
  state = {...current(), [key]: value}
  savePreference(keys[key], value)
  listeners.forEach((listener) => listener())
}
export const useVideoPrefs = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    current,
  )
/** Tests start from what storage holds. */
export const reloadVideoPrefs = () => {
  state = undefined
  listeners.forEach((listener) => listener())
}
