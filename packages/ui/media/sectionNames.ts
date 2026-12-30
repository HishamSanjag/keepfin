// The names of a page's sections, the same words on the page and in the Customize panel, and what a person can add of their own.
import {useMemo} from 'react'
import {isOwnSection, type PageId} from '../../shared/core/pages'
import {musicVideoWords} from '../../shared/library'
import {useLibrary, useLibrarySettings} from '../library/libStore'
import {smartPlaylists, smartTitle, type SmartId} from '../library/model'

const names: Partial<Record<PageId, Record<string, string>>> = {
  home: {
    downloading: 'Downloading now',
    'jump-back-in': 'Jump back in',
    continue: 'Continue watching',
    mixes: 'Made from your listening',
    'new-releases': 'New from artists you follow',
    'added-videos': 'New videos',
    'added-music': 'New music',
    'music-videos': musicVideoWords.shelf,
    photos: 'New photos',
  },
  library: {spaces: 'Spaces', playlists: 'Playlists', albums: 'Albums', artists: 'Artists', videos: 'Videos', photos: 'Photos', collections: 'Downloaded collections'},
  artist: {'top-songs': 'Most played', albums: 'Albums', videos: 'Videos'},
  search: {songs: 'Songs', artists: 'Artists', albums: 'Albums', videos: 'Videos', playlists: 'Playlists', photos: 'Photos'},
}

/** Undefined for a section this app shows in a way of its own (an artist's list of all songs). */
export const sectionName = (page: PageId, id: string): string | undefined => names[page]?.[id]

export type OwnChoice = {id: string; name: string; group: 'Playlists' | 'Downloaded' | 'Spaces' | 'Smart'; icon: string}

/** Everything of the person's own that can be a section of Home or the Library. */
export function useOwnChoices(): OwnChoice[] {
  const {playlists, downloaded} = useLibrary()
  const settings = useLibrarySettings()
  return useMemo(
    () => [
      ...playlists.map((entry) => ({id: `playlist:${entry.id}`, name: entry.name, group: 'Playlists' as const, icon: 'queue'})),
      ...downloaded.map((entry) => ({id: `collection:${entry.id}`, name: entry.name, group: 'Downloaded' as const, icon: 'download'})),
      ...(settings?.spaces ?? []).map((entry) => ({id: `space:${entry.id}`, name: entry.name, group: 'Spaces' as const, icon: 'folder'})),
      ...smartPlaylists.map((entry) => ({id: `smart:${entry.id}`, name: entry.name, group: 'Smart' as const, icon: entry.icon})),
    ],
    [playlists, downloaded, settings?.spaces],
  )
}

/** The name of any section, built in or the person's own; undefined when what it showed is gone. */
export function useSectionName(page: PageId): (id: string) => string | undefined {
  const own = useOwnChoices()
  return useMemo(() => {
    const byId = new Map(own.map((entry) => [entry.id, entry.name]))
    return (id: string) => {
      if (!isOwnSection(id)) return sectionName(page, id)
      const [kind, ...rest] = id.split(':')
      if (kind === 'artist' || kind === 'album') return rest.join(':').split('\n')[0] || undefined
      return byId.get(id) ?? (kind === 'smart' ? smartTitle(rest[0] as SmartId) : undefined)
    }
  }, [own, page])
}
