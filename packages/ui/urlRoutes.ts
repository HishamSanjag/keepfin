// The web page's addresses: each page Keepfin shows has one (/home, /library/album/…, /settings/account), so Back, reload and bookmarks work.
import type {LibFilter, LibView} from './library/libNav'
import type {SettingsGroup, Tab} from './nav'

export type RoutePage = {tab: Tab; group?: SettingsGroup; listing?: boolean; view?: LibView; filter?: LibFilter}

const FILTERS: readonly LibFilter[] = ['all', 'songs', 'albums', 'artists', 'videos', 'photos', 'playlists', 'collections', 'spaces']
const enc = encodeURIComponent

function libraryPath(view: LibView): string {
  switch (view.type) {
    case 'home':
      return ''
    case 'spaces':
      return '/spaces'
    case 'trash':
      return '/trash'
    case 'musicVideos':
      return '/music-videos'
    case 'mixes':
      return '/mixes'
    case 'mix':
      return `/mix/${enc(view.id)}`
    case 'space':
      return `/space/${enc(view.id)}`
    case 'smart':
      return `/smart/${enc(view.id)}`
    case 'collection':
      return `/collection/${enc(view.id)}`
    case 'playlist':
      return `/playlist/${enc(view.id)}`
    case 'shared':
      return `/shared/${enc(view.id)}`
    case 'album':
      return `/album/${enc(view.key)}`
    case 'artist':
      return `/artist/${enc(view.key)}`
  }
}

export function pathOf(page: RoutePage): string {
  switch (page.tab) {
    case 'Home':
      return '/home'
    case 'Search':
      return '/search'
    case 'Downloads':
      return '/downloads'
    case 'Settings':
      return page.listing || !page.group ? '/settings' : `/settings/${enc(page.group)}`
    case 'Library': {
      const view = page.view ?? {type: 'home'}
      const filter = view.type === 'home' && page.filter && page.filter !== 'all' ? `?filter=${page.filter}` : ''
      return `/library${libraryPath(view)}${filter}`
    }
  }
}

function libraryView(kind: string | undefined, value: string | undefined): LibView | undefined {
  if (!kind) return {type: 'home'}
  if (kind === 'spaces') return {type: 'spaces'}
  if (kind === 'trash') return {type: 'trash'}
  if (kind === 'music-videos') return {type: 'musicVideos'}
  if (kind === 'mixes') return {type: 'mixes'}
  if (!value) return undefined
  switch (kind) {
    case 'space':
      return {type: 'space', id: value}
    case 'smart':
      return {type: 'smart', id: value as Extract<LibView, {type: 'smart'}>['id']}
    case 'mix':
      return {type: 'mix', id: value as Extract<LibView, {type: 'mix'}>['id']}
    case 'collection':
      return {type: 'collection', id: value}
    case 'playlist':
      return {type: 'playlist', id: value}
    case 'shared':
      return {type: 'shared', id: value}
    case 'album':
      return {type: 'album', key: value}
    case 'artist':
      return {type: 'artist', key: value}
  }
}

/** What is open over the page: a video, a song's music video, a photo or the full music player. Each has its own address too. */
export type Layer = {kind: 'video' | 'musicVideo' | 'image'; id: string} | {kind: 'player'}

const layerWords = {video: 'watch', musicVideo: 'music-video', image: 'photo'} as const

export const layerPath = (layer: Layer) => (layer.kind === 'player' ? '/playing' : `/${layerWords[layer.kind]}/${enc(layer.id)}`)

/** The layer an address names (/watch/<id>, /music-video/<id>, /photo/<id>, /playing), or undefined. */
export function layerOf(pathname: string): Layer | undefined {
  let parts: string[]
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return undefined
  }
  const [first, id] = parts
  if (first === 'playing' && parts.length === 1) return {kind: 'player'}
  const kind = (Object.keys(layerWords) as (keyof typeof layerWords)[]).find((name) => layerWords[name] === first)
  if (kind && id && parts.length === 2) return {kind, id}
}

export const sameLayer = (a?: Layer, b?: Layer) => (a && b ? layerPath(a) === layerPath(b) : a === b)

/** The page an address names; undefined for the bare address (the start page decides) and for addresses Keepfin does not know. */
export function pageOf(pathname: string, search = ''): RoutePage | undefined {
  let parts: string[]
  try {
    parts = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return undefined
  }
  const [first, kind, value] = parts
  switch (first) {
    case 'home':
      return {tab: 'Home'}
    case 'search':
      return {tab: 'Search'}
    case 'downloads':
      return {tab: 'Downloads'}
    case 'settings':
      return kind ? {tab: 'Settings', group: kind as SettingsGroup} : {tab: 'Settings', listing: true}
    case 'library': {
      const view = libraryView(kind, value)
      if (!view) return undefined
      const asked = new URLSearchParams(search).get('filter') as LibFilter | null
      return {tab: 'Library', view, filter: asked && FILTERS.includes(asked) ? asked : 'all'}
    }
  }
}
