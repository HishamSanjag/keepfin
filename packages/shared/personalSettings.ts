// What each person on a Keepfin Server keeps for themselves; every other setting belongs to the server.
export const PERSONAL_SETTINGS = [
  'defaultPreset',
  'options',
  'youtubeMusic',
  'musicVideos',
  'startPage',
  'newReleasesOnHome',
  'library.openWith',
  'library.normalize',
  'library.crossfade',
] as const

export type PersonalSettingPath = (typeof PERSONAL_SETTINGS)[number]

export const isPersonalSetting = (path: string): path is PersonalSettingPath => (PERSONAL_SETTINGS as readonly string[]).includes(path)

type Plain = Record<string, unknown>

export const isPlain = (value: unknown): value is Plain => !!value && typeof value === 'object' && !Array.isArray(value)

/** Sets a dotted path ('library.crossfade') inside a plain object, making the folders on the way. */
export function setAt(target: Plain, dotted: string, value: unknown) {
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
