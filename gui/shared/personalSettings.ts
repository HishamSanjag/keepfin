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
