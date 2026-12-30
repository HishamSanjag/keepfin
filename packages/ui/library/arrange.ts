// Lists in the order a person chose, with the months over a list by date and the places its jump strip offers.
import type {LibraryItem} from '../../shared/library'
import type {ListPrefs, SortKey} from '../../shared/core/pages'
import type {Jump} from './JumpStrip'
import {compareText, norm, sortItems, type Album, type Artist, type SortKey as ItemSort} from './model'
import type {Group} from './VirtualCollection'

type Order = Pick<ListPrefs, 'sort' | 'reverse'>
const turned = <T>(list: T[], reverse: boolean) => (reverse ? list.reverse() : list)

/** `order` keeps the list as it is given (an album's tracks, a playlist). */
export function arrangeItems(items: readonly LibraryItem[], {sort, reverse}: Order): LibraryItem[] {
  if (sort === 'order' || sort === 'count') return turned([...items], reverse)
  if (sort === 'year') return turned([...items].sort((a, b) => (b.year || 0) - (a.year || 0) || compareText(a.title, b.title)), reverse)
  return turned(sortItems([...items], sort as ItemSort), reverse)
}

const newest = (items: readonly LibraryItem[]) => items.reduce((latest, item) => Math.max(latest, item.addedAt), 0)

export function arrangeAlbums(albums: readonly Album[], {sort, reverse}: Order): Album[] {
  const by: Partial<Record<SortKey, (a: Album, b: Album) => number>> = {
    artist: (a, b) => compareText(a.artist, b.artist) || (a.year || 0) - (b.year || 0),
    year: (a, b) => (b.year || 0) - (a.year || 0) || compareText(a.title, b.title),
    duration: (a, b) => b.duration - a.duration,
  }
  if (sort === 'added') {
    const when = new Map(albums.map((album) => [album, newest(album.items)]))
    return turned([...albums].sort((a, b) => when.get(b)! - when.get(a)!), reverse)
  }
  return turned([...albums].sort(by[sort] ?? ((a, b) => compareText(a.title, b.title))), reverse)
}

export function arrangeArtists(artists: readonly Artist[], {sort, reverse}: Order): Artist[] {
  if (sort === 'count') return turned([...artists].sort((a, b) => b.songs.length - a.songs.length || compareText(a.name, b.name)), reverse)
  if (sort === 'added') {
    const when = new Map(artists.map((artist) => [artist, newest(artist.songs)]))
    return turned([...artists].sort((a, b) => when.get(b)! - when.get(a)!), reverse)
  }
  return turned([...artists].sort((a, b) => compareText(a.name, b.name)), reverse)
}

const LONG = 60
const monthName = new Intl.DateTimeFormat(undefined, {month: 'long', year: 'numeric'})
const monthShort = new Intl.DateTimeFormat(undefined, {month: 'short'})

/** The months of a list by date: `Group`s for headings over the items. */
export function monthsOf(items: readonly LibraryItem[]): Group[] {
  const groups: (Group & {key: number})[] = []
  for (const item of items) {
    const date = new Date(item.addedAt)
    const key = date.getFullYear() * 12 + date.getMonth()
    const last = groups.at(-1)
    if (last?.key === key) last.count++
    else groups.push({key, label: monthName.format(date), count: 1})
  }
  return groups
}

function letterJumps(names: readonly (string | undefined)[]): Jump[] {
  const jumps: Jump[] = []
  names.forEach((name, index) => {
    const first = norm(name)[0]?.toUpperCase()
    const letter = first && /\p{L}/u.test(first) ? first : '#'
    if (jumps.at(-1)?.label !== letter) jumps.push({label: letter, index})
  })
  // a list with many alphabets would not fit: every other place is enough
  return thin(jumps)
}

function dateJumps(items: readonly LibraryItem[]): Jump[] {
  const jumps: (Jump & {key: number})[] = []
  items.forEach((item, index) => {
    const date = new Date(item.addedAt)
    const key = date.getFullYear() * 12 + date.getMonth()
    if (jumps.at(-1)?.key !== key) jumps.push({key, label: monthName.format(date), short: date.getMonth() === 0 || !jumps.length ? String(date.getFullYear()) : monthShort.format(date), index})
  })
  if (jumps.length <= 24) return jumps
  const years = new Map<string, Jump>()
  for (const jump of jumps) {
    const year = String(Math.floor(jump.key / 12))
    if (!years.has(year)) years.set(year, {label: year, index: jump.index})
  }
  return thin([...years.values()])
}
const thin = (jumps: Jump[]) => (jumps.length <= 30 ? jumps : jumps.filter((_, index) => index % Math.ceil(jumps.length / 30) === 0))

/** Where the strip beside a long list can jump; short lists and orders without places get none. */
export function jumpsOf(items: readonly LibraryItem[], sort: SortKey): Jump[] | undefined {
  if (items.length < LONG) return undefined
  if (sort === 'added') return dateJumps(items)
  if (sort === 'title') return letterJumps(items.map((item) => item.title))
  if (sort === 'artist') return letterJumps(items.map((item) => item.artist || item.albumArtist))
  if (sort === 'album') return letterJumps(items.map((item) => item.album))
  return undefined
}
export const nameJumps = (names: readonly string[]) => (names.length < LONG ? undefined : letterJumps(names))
