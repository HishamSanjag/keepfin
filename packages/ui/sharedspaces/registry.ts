// Items of spaces other people share, as the player and the lists look them up by id. They are never part of the person's own library:
// this map only lets the existing rows, menus and player find an item by its id.
import type {LibraryItem} from '../../shared/library'
import type {SharedItemView} from '../../shared/serverMode'

const items = new Map<string, LibraryItem>()
/** Items whose file cannot be played now (not kept, and the server does not answer). */
const unavailable = new Set<string>()
const listeners = new Map<string, Set<() => void>>()

export const sharedItem = (id: string) => items.get(id)
export const isSharedItem = (id: string) => items.has(id)
export const isUnavailable = (id: string) => unavailable.has(id)

/** Lets a row follow its own item. */
export function subscribeShared(id: string) {
  return (listener: () => void) => {
    let set = listeners.get(id)
    if (!set) listeners.set(id, (set = new Set()))
    set.add(listener)
    return () => void set!.delete(listener)
  }
}

const asItem = (view: SharedItemView, space: string): LibraryItem => ({
  id: view.id,
  space,
  path: '',
  folder: '',
  kind: view.media,
  title: view.title,
  size: view.size,
  modifiedAt: view.addedAt,
  addedAt: view.addedAt,
  hasArt: view.hasArt,
  ...(view.artist ? {artist: view.artist} : {}),
  ...(view.album ? {album: view.album} : {}),
  ...(view.albumArtist ? {albumArtist: view.albumArtist} : {}),
  ...(view.track !== undefined ? {track: view.track} : {}),
  ...(view.disc !== undefined ? {disc: view.disc} : {}),
  ...(view.year !== undefined ? {year: view.year} : {}),
  ...(view.genre ? {genre: view.genre} : {}),
  ...(view.duration !== undefined ? {duration: view.duration} : {}),
  ...(view.favorite ? {favorite: true} : {}),
})

/** Puts the items of one space in the map (replacing what it held for them) and says which of them cannot play now. */
export function registerShared(views: readonly SharedItemView[], space: string, online: boolean): LibraryItem[] {
  const out = views.map((view) => {
    const item = asItem(view, space)
    items.set(item.id, item)
    if (!online && !view.kept) unavailable.add(item.id)
    else unavailable.delete(item.id)
    listeners.get(item.id)?.forEach((listener) => listener())
    return item
  })
  return out
}

export function setSharedFavorite(id: string, favorite: boolean) {
  const item = items.get(id)
  if (!item) return
  items.set(id, {...item, favorite})
  listeners.get(id)?.forEach((listener) => listener())
}
