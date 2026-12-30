// What a search finds, and which one thing is most likely meant. The albums and artists are grouped once per library, not once per letter.
import type {Collection, LibraryItem} from '../../shared/library'
import {isSong} from './libStore'
import {groupAlbums, groupArtists, matchesQuery, norm, queryWords, type Album, type Artist} from './model'

export type SearchPool = {items: LibraryItem[]; albums: Album[]; artists: Artist[]; collections: Collection[]}
export type Found = {songs: LibraryItem[]; videos: LibraryItem[]; photos: LibraryItem[]; albums: Album[]; artists: Artist[]; playlists: Collection[]}
export type Top = {type: 'artist'; artist: Artist} | {type: 'album'; album: Album} | {type: 'playlist'; playlist: Collection} | {type: 'item'; item: LibraryItem}

export function searchPool(items: readonly LibraryItem[], collections: readonly Collection[]): SearchPool {
  const playable = items.filter((item) => item.kind !== 'other' && !item.missing)
  const songs = playable.filter(isSong)
  const albums = groupAlbums(songs)
  return {items: playable, albums, artists: groupArtists(songs, albums), collections: [...collections]}
}

/** 4: the name itself; 3: its beginning; 2: the beginning of one of its words; 1: somewhere in it; 0: not in it. */
export function closeness(name: string | undefined, query: string): number {
  const text = norm(name)
  const wanted = norm(query)
  if (!text || !wanted) return 0
  if (text === wanted) return 4
  if (text.startsWith(wanted)) return 3
  if (text.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(wanted))) return 2
  return text.includes(wanted) ? 1 : 0
}

/** The closest names first; the rest keep their order. */
const byName = <T>(list: T[], name: (entry: T) => string | undefined, query: string): T[] =>
  list
    .map((entry, at) => ({entry, at, near: closeness(name(entry), query)}))
    .sort((a, b) => b.near - a.near || a.at - b.at)
    .map(({entry}) => entry)

export function searchFor(pool: SearchPool, query: string): Found | undefined {
  const words = queryWords(query)
  if (!words.length) return undefined
  const has = (value: string) => {
    const key = norm(value)
    return words.every((word) => key.includes(word))
  }
  const hits = byName(pool.items.filter((item) => matchesQuery(item, words)), (item) => item.title, query)
  return {
    songs: hits.filter(isSong),
    // a video kept as a song is under Songs only
    videos: hits.filter((item) => item.kind === 'video' && !isSong(item)),
    photos: hits.filter((item) => item.kind === 'image'),
    albums: byName(pool.albums.filter((album) => has(`${album.title} ${album.artist}`)), (album) => album.title, query),
    artists: byName(pool.artists.filter((artist) => has(artist.name)), (artist) => artist.name, query),
    playlists: byName(pool.collections.filter((entry) => has(entry.name)), (entry) => entry.name, query),
  }
}

/** An artist wins over an album, an album over a playlist and those over one item, when their names are as close. */
export function topOf(found: Found, query: string): Top | undefined {
  const candidates: {near: number; top: Top}[] = []
  if (found.artists[0]) candidates.push({near: closeness(found.artists[0].name, query), top: {type: 'artist', artist: found.artists[0]}})
  if (found.albums[0]) candidates.push({near: closeness(found.albums[0].title, query), top: {type: 'album', album: found.albums[0]}})
  if (found.playlists[0]) candidates.push({near: closeness(found.playlists[0].name, query), top: {type: 'playlist', playlist: found.playlists[0]}})
  for (const item of [found.songs[0], found.videos[0]]) if (item) candidates.push({near: closeness(item.title, query), top: {type: 'item', item}})
  return candidates.reduce<(typeof candidates)[number] | undefined>((best, next) => (!best || next.near > best.near ? next : best), undefined)?.top
}
