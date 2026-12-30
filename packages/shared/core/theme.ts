// Adapter between the shared core and the themes. This is the only file that imports the core's theme package. The core holds every
// set of colours and the rule that keeps text readable on it, whatever accent a person picks.
import {themeAccentsJson, themeMeasuresJson, themePrefsReadJson, themePresetsJson, themeShownJson, themeWash} from '../../../build/core-js/keepfin-core.mjs'

export type ThemeMode = 'system' | 'light' | 'dark'
export type Corners = 'sharp' | 'standard' | 'round'
export type Density = 'compact' | 'standard' | 'roomy'
export type Typeface = 'keepfin' | 'system'
/** `accent`: empty for the set's own, a ready-made accent's id, `system`, or `#rrggbb`. `dark` and `light` name the set shown in each. */
export type ThemePrefs = {
  mode: ThemeMode
  dark: string
  light: string
  accent: string
  contrast: boolean
  corners: Corners
  density: Density
  typeface: Typeface
  /** The top of a page takes the colour of its artwork. */
  artwork: boolean
}
/** Colours by token name, without the leading dashes. */
export type ThemeTokens = Record<string, string>
export type ThemePreset = {id: string; name: string; dark: boolean; tokens: ThemeTokens}
export type ThemeAccent = {id: string; name: string; color: string}
/** `contrast`: the stronger version of the set. */
export type ShownTheme = {id: string; dark: boolean; contrast: boolean; tokens: ThemeTokens}
export type ThemeMeasures = {
  corners: Record<Corners, {label: string; control: number; card: number; panel: number}>
  density: Record<Density, {label: string; row: number; control: number; gap: number}>
}

export const SYSTEM_ACCENT = 'system'

export const readThemePrefs = (saved: unknown): ThemePrefs => JSON.parse(themePrefsReadJson(saved === undefined ? '' : JSON.stringify(saved))) as ThemePrefs
export const themePresets = (): ThemePreset[] => JSON.parse(themePresetsJson()) as ThemePreset[]
export const themeAccents = (preset: string): ThemeAccent[] => JSON.parse(themeAccentsJson(preset)) as ThemeAccent[]
/** What the choices show now, given what the system asks for. */
export const shownTheme = (prefs: ThemePrefs, system: {dark: boolean; moreContrast: boolean; accent: string}): ShownTheme =>
  JSON.parse(themeShownJson(JSON.stringify(prefs), system.dark, system.moreContrast, system.accent)) as ShownTheme
/** The colour of a page's top for artwork whose main colour is `rgb`. */
export const washOf = (preset: string, [r, g, b]: readonly [number, number, number]): string => themeWash(preset, r, g, b)
export const themeMeasures = JSON.parse(themeMeasuresJson()) as ThemeMeasures
