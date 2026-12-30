// The places in the sidebar and which one is lit: every page of the app belongs to exactly one of them.
import {setLibFilter, setLibView, type LibFilter, type LibView} from '../library/libNav'
import {navigate, type Tab} from '../nav'

export type NavPlace = 'Home' | 'Library' | 'Music' | 'Videos' | 'Photos' | 'Playlists' | 'Downloads'

export const placeIcons: Record<NavPlace, string> = {Home: 'home', Library: 'library', Music: 'music', Videos: 'video', Photos: 'image', Playlists: 'queue', Downloads: 'download'}

const filterOf: Partial<Record<NavPlace, LibFilter>> = {Library: 'all', Music: 'songs', Videos: 'videos', Photos: 'photos', Playlists: 'playlists'}

/** Opens the root of a place, whatever page of it was open. */
export function openPlace(place: NavPlace) {
  const filter = filterOf[place]
  if (!filter) return navigate(place as Tab)
  setLibFilter(filter)
  setLibView({type: 'home'})
  navigate('Library')
}

const placeOfFilter: Record<LibFilter, NavPlace> = {
  all: 'Library',
  spaces: 'Library',
  songs: 'Music',
  albums: 'Music',
  artists: 'Music',
  videos: 'Videos',
  photos: 'Photos',
  playlists: 'Playlists',
  collections: 'Playlists',
}

/** The lit row. A space, playlist or shared space has a row of its own in the sidebar, so no place is lit for it (`own`). */
export function placeOf(tab: Tab, view: LibView, filter: LibFilter): NavPlace | 'own' | undefined {
  if (tab !== 'Library') return tab === 'Home' || tab === 'Downloads' ? tab : undefined
  switch (view.type) {
    case 'home':
      return placeOfFilter[filter]
    case 'album':
    case 'artist':
      return 'Music'
    case 'musicVideos':
      return 'Videos'
    case 'mix':
    case 'mixes':
      return 'Home'
    case 'smart':
      return 'Playlists'
    case 'spaces':
    case 'trash':
      return 'Library'
    default:
      return 'own'
  }
}

/** The spaces the places already show in full (all songs, all videos, all photos); their own page is reached from Library > Spaces. */
export const spacesInPlaces: Partial<Record<string, NavPlace>> = {music: 'Music', videos: 'Videos', photos: 'Photos'}
