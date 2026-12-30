// How the app looks: the theme choices (packages/shared/core/theme.ts turns them into colours) and the interface size. The colours are
// written on the root as CSS variables, so every sheet follows them; tokens.css holds the same values for the first moment.
import {useSyncExternalStore} from 'react'
import {readThemePrefs, shownTheme, themeMeasures, washOf, type ShownTheme, type ThemePrefs} from '../shared/core/theme'
import {native, request} from './bridge'
import {onAccent, systemAccent} from './systemAccent'
import {getUiItem, setUiItem} from './uiPrefs'
import {readPreference, readScale, savePreference} from './prefs'

const LOOK = 'keepfin-look'
/** Dark, Light or System, as versions before the themes saved it. */
const OLD_THEME = 'keepfin-theme'
const TITLE_BAR = 52

const ask = (query: string) => (typeof matchMedia === 'function' ? matchMedia(query) : undefined)
const darkQuery = ask('(prefers-color-scheme: dark)')
const contrastQuery = ask('(prefers-contrast: more)')

const savedLook = () => readThemePrefs(readPreference<unknown>(LOOK, undefined) ?? {mode: getUiItem(OLD_THEME)})

type State = {look: ThemePrefs; scale: number; shown: ShownTheme}
const now = (look: ThemePrefs) => shownTheme(look, {dark: darkQuery?.matches !== false, moreContrast: !!contrastQuery?.matches, accent: systemAccent()})
let state: State
const listeners = new Set<() => void>()
let reported = ''

function apply() {
  const root = document.documentElement
  const {look, scale, shown} = state
  root.dataset.theme = shown.dark ? 'dark' : 'light'
  root.dataset.preset = shown.id
  root.toggleAttribute('data-contrast', shown.id.startsWith('contrast-'))
  root.dataset.corners = look.corners
  root.dataset.density = look.density
  root.dataset.typeface = look.typeface
  root.style.colorScheme = root.dataset.theme
  for (const [name, value] of Object.entries(shown.tokens)) root.style.setProperty(`--${name}`, value)
  const corners = themeMeasures.corners[look.corners]
  const density = themeMeasures.density[look.density]
  const measures = {
    'r-sm': Math.max(2, corners.control - 2),
    'r-md': corners.control,
    'r-card': corners.card,
    'r-lg': corners.card,
    'r-xl': corners.panel,
    'row-h': density.row,
    'control-h': density.control,
    'card-gap': density.gap,
  }
  for (const [name, value] of Object.entries(measures)) root.style.setProperty(`--${name}`, `${value}px`)
  // CSS zoom keeps every px value proportional; layouts respond through container queries.
  root.style.zoom = String(scale / 100)
  root.style.setProperty('--zoom', String(scale / 100))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', shown.tokens.floor)
  if (!native) return
  // Main keeps the window wide enough for this size and gives the window's own buttons the colours of the top bar.
  const frame = {scale, look: {floor: shown.tokens.floor, text: shown.tokens['text-2'], dark: shown.dark, height: Math.round((TITLE_BAR * scale) / 100)}}
  const key = JSON.stringify(frame)
  if (key === reported) return
  reported = key
  request({op: 'windowScale', ...frame}).catch(() => {})
}

function set(next: Partial<Pick<State, 'look' | 'scale'>>) {
  const look = next.look ?? state.look
  state = {look, scale: next.scale ?? state.scale, shown: now(look)}
  apply()
  listeners.forEach((listener) => listener())
}

export function initAppearance() {
  const look = savedLook()
  state = {look, scale: readScale(), shown: now(look)}
  apply()
  const again = () => set({})
  darkQuery?.addEventListener('change', again)
  contrastQuery?.addEventListener('change', again)
  onAccent(again)
}

export const getScale = () => state?.scale ?? readScale()
export function setScale(scale: number) {
  const next = Math.max(80, Math.min(140, Math.round(scale / 5) * 5))
  setUiItem('keepfin-scale', String(next))
  set({scale: next})
}
export const getLook = () => state.look
export function setLook(change: Partial<ThemePrefs>) {
  const look = readThemePrefs({...state.look, ...change})
  savePreference(LOOK, look)
  set({look})
}
/** Chooses a set of colours: it becomes the dark or the light one, and shows at once. */
export function choosePreset(id: string, dark: boolean) {
  const {mode} = state.look
  const systemShows = darkQuery?.matches !== false
  // following the system stays on while the set belongs to what the system shows now
  const follow = mode === 'system' && systemShows === dark
  setLook({[dark ? 'dark' : 'light']: id, mode: follow ? 'system' : dark ? 'dark' : 'light'})
}
/** The colour of a page's top for artwork whose main colour is `r, g, b`; undefined when the person switched it off. */
export function washFor(rgb: string | undefined, {look, shown}: Pick<State, 'look' | 'shown'>): string | undefined {
  if (!rgb || !look.artwork) return undefined
  const parts = rgb.split(',').map(Number)
  return parts.length === 3 && parts.every(Number.isFinite) ? washOf(shown.id, parts as [number, number, number]) : undefined
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useAppearance = () => useSyncExternalStore(subscribe, () => state)
