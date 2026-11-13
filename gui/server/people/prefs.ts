// One person's own preferences on a Keepfin Server: the personal part of Settings, Home pins and appearance.
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../files.js'
import {downloadPresets, type Settings} from '../../shared/contracts.js'
import {isPersonalSetting, PERSONAL_SETTINGS, type PersonalSettingPath} from '../../shared/personalSettings.js'

export const MAX_UI_KEYS = 200
export const MAX_UI_VALUE = 4096
export const MAX_PINS = 200
const MAX_OPTIONS_JSON = 4096
const WRITE_DELAY = 500

type Plain = Record<string, unknown>

/** A settings-shaped patch plus the personal extras. */
export type PrefsPatch = Plain & {pins?: unknown; ui?: unknown}

export type Prefs = {settings: Plain; pins: string[]; ui: Record<string, string>}

const isPlain = (value: unknown): value is Plain => !!value && typeof value === 'object' && !Array.isArray(value)
const oneOf = (...values: string[]) => (value: unknown) => typeof value === 'string' && values.includes(value)
const isBoolean = (value: unknown) => typeof value === 'boolean'

const validators: Record<PersonalSettingPath, (value: unknown) => boolean> = {
  defaultPreset: oneOf(...downloadPresets.map((preset) => preset.id)),
  options: (value) => isPlain(value) && JSON.stringify(value).length <= MAX_OPTIONS_JSON,
  youtubeMusic: oneOf('audio', 'video'),
  musicVideos: isBoolean,
  startPage: oneOf('downloads', 'library', 'last'),
  newReleasesOnHome: isBoolean,
  'library.openWith': oneOf('keepfin', 'system'),
  'library.normalize': isBoolean,
  'library.crossfade': (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 12,
}

const valueAt = (source: Plain, dotted: string): unknown => dotted.split('.').reduce<unknown>((node, key) => (isPlain(node) ? node[key] : undefined), source)

function setAt(target: Plain, dotted: string, value: unknown) {
  const keys = dotted.split('.')
  let node = target
  for (const key of keys.slice(0, -1)) {
    if (!isPlain(node[key])) node[key] = {}
    node = node[key] as Plain
  }
  node[keys[keys.length - 1]] = value
}

/** Splits a settings patch into the part a person keeps and the part that belongs to the server. */
export function splitPatch(patch: unknown): {personal: Plain; server: Plain} {
  const personal: Plain = {}
  const server: Plain = {}
  if (!isPlain(patch)) return {personal, server}
  for (const [key, value] of Object.entries(patch)) {
    if (isPlain(value) && key === 'library') {
      for (const [sub, inner] of Object.entries(value)) setAt(isPersonalSetting(`library.${sub}`) ? personal : server, `library.${sub}`, inner)
    } else setAt(isPersonalSetting(key) ? personal : server, key, value)
  }
  return {personal, server}
}

export class PersonPrefs {
  private data: Prefs = {settings: {}, pins: [], ui: {}}
  private timer?: NodeJS.Timeout
  private dirty = false
  private readonly file: string

  constructor(dir: string, private readonly delay = WRITE_DELAY) {
    this.file = path.join(dir, 'prefs.json')
  }

  load() {
    const raw = readJson<Partial<Prefs>>(this.file, {})
    this.data = {settings: {}, pins: [], ui: {}}
    this.take({...(isPlain(raw.settings) ? raw.settings : {}), pins: raw.pins, ui: raw.ui}, false)
  }

  get(): Prefs {
    return structuredClone(this.data)
  }

  /** Keeps the valid personal values of a patch and ignores everything else; `ui` entries set to null are removed. */
  apply(patch: PrefsPatch) {
    this.take(patch, true)
    this.dirty = true
    this.schedule()
  }

  /** The settings with this person's values on top. */
  merge(settings: Settings): Settings {
    const result = structuredClone(settings) as unknown as Plain
    for (const dotted of PERSONAL_SETTINGS) {
      const value = valueAt(this.data.settings, dotted)
      if (value !== undefined) setAt(result, dotted, structuredClone(value))
    }
    return result as unknown as Settings
  }

  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.dirty) return
    this.dirty = false
    writeJsonAtomic(this.file, {version: 1, ...this.data})
  }

  close() {
    this.flush()
  }

  private take(patch: PrefsPatch, strict: boolean) {
    const {personal} = splitPatch(patch)
    for (const dotted of PERSONAL_SETTINGS) {
      const value = valueAt(personal, dotted)
      if (value !== undefined && validators[dotted](value)) setAt(this.data.settings, dotted, structuredClone(value))
    }
    if (Array.isArray(patch.pins)) {
      const pins = patch.pins.filter((pin): pin is string => typeof pin === 'string' && pin.length > 0 && pin.length <= 256)
      this.data.pins = [...new Set(pins)].slice(0, MAX_PINS)
    }
    if (isPlain(patch.ui)) {
      const ui = {...this.data.ui}
      for (const [key, value] of Object.entries(patch.ui)) {
        if (value === null) delete ui[key]
        else if (typeof value === 'string' && value.length <= MAX_UI_VALUE && key.length > 0 && key.length <= 128) ui[key] = value
      }
      if (Object.keys(ui).length > MAX_UI_KEYS) {
        if (strict) throw new Error('There are too many appearance settings.')
        return
      }
      this.data.ui = ui
    }
  }

  private schedule() {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      try {
        this.flush()
      } catch (error) {
        console.error("Could not save a person's preferences:", error)
      }
    }, this.delay)
    this.timer.unref()
  }
}
