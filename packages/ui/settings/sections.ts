// The Settings categories, and the redirect map from the section ids earlier versions used. Pure: nav.ts and the search index import it.

export type SettingsCategory = 'downloads' | 'library' | 'storage' | 'devices' | 'server' | 'appearance' | 'notifications' | 'help' | 'support' | 'about' | 'account' | 'people'

/** Section ids that existed before the categories were reorganised. They still work as navigation targets. */
export type LegacySection = 'general' | 'performance' | 'accounts' | 'network' | 'updates' | 'guide'

export type SettingsGroup = SettingsCategory | LegacySection

export const categories: {id: SettingsCategory; label: string; icon: string}[] = [
  {id: 'downloads', label: 'Downloads', icon: 'download'},
  {id: 'library', label: 'Library & playback', icon: 'video-library'},
  {id: 'storage', label: 'Storage & copies', icon: 'folder'},
  {id: 'devices', label: 'Devices', icon: 'devices'},
  {id: 'server', label: 'Server', icon: 'server'},
  {id: 'appearance', label: 'Appearance', icon: 'palette'},
  {id: 'notifications', label: 'Notifications', icon: 'bell'},
  {id: 'help', label: 'Help', icon: 'help'},
  {id: 'support', label: 'Support Keepfin', icon: 'heart'},
  {id: 'about', label: 'About Keepfin', icon: 'info'},
]

/** The two pages only Keepfin Server has. They are not part of the desktop rail. */
export const serverCategories: {id: SettingsCategory; label: string; icon: string}[] = [
  {id: 'account', label: 'Account', icon: 'user'},
  {id: 'people', label: 'People', icon: 'people'},
]

/** What a signed-in server person can see. The desktop (not [server]) sees the nine categories as always. */
export function visibleCategories(server: boolean, owner: boolean): {id: SettingsCategory; label: string; icon: string}[] {
  if (!server) return categories
  const shown: SettingsCategory[] = owner
    ? ['downloads', 'library', 'storage', 'appearance', 'account', 'people', 'help', 'support', 'about']
    : ['appearance', 'account', 'help', 'support', 'about']
  const all = [...categories, ...serverCategories]
  return shown.map((id) => all.find((item) => item.id === id)!)
}

/** Settings that exist only on the desktop: their search results are left out on the server. */
export const desktopOnlyAnchors: ReadonlySet<string> = new Set(['open-with', 'device-music-switch', 'device-music-folders', 'windows-music', 'start-over', 'start-over-storage', 'whats-new'])

export type SettingsTarget = {category: SettingsCategory; /** The setting or group to scroll to and highlight. */ anchor?: string}

const redirects: Record<LegacySection | SettingsCategory, SettingsTarget> = {
  // unchanged ids
  downloads: {category: 'downloads'},
  library: {category: 'library'},
  storage: {category: 'storage'},
  devices: {category: 'devices'},
  server: {category: 'server'},
  appearance: {category: 'appearance'},
  notifications: {category: 'notifications'},
  help: {category: 'help'},
  support: {category: 'support'},
  about: {category: 'about'},
  account: {category: 'account'},
  people: {category: 'people'},
  // old ids
  general: {category: 'appearance'},
  performance: {category: 'downloads', anchor: 'speed'},
  accounts: {category: 'downloads', anchor: 'signin'},
  network: {category: 'downloads', anchor: 'proxy'},
  updates: {category: 'about', anchor: 'updates'},
  guide: {category: 'help', anchor: 'guide'},
}

/** Where a section id (new or old) lands. An unknown id opens the first category. An explicit [anchor] wins over the redirect's own. */
export function resolveSection(id: string, anchor?: string): SettingsTarget {
  const found = Object.prototype.hasOwnProperty.call(redirects, id) ? redirects[id as SettingsGroup] : redirects.downloads
  return {category: found.category, anchor: anchor ?? found.anchor}
}

export const categoryLabel = (id: SettingsCategory) => [...categories, ...serverCategories].find((item) => item.id === id)?.label ?? id
