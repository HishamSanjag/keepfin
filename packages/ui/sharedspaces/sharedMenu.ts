// The item menu of a song in a space someone shared: play, queue, favourite and a playlist of your own. Nothing here changes the shared space.
import type {LibraryItem} from '../../shared/library'
import {getLibrary} from '../library/libStore'
import type {MenuItem} from '../ui/Menu'
import {playAll, playItem} from '../player/play'
import {addToQueue, playNext} from '../player/playerStore'
import {isUnavailable} from './registry'
import {addSharedToPlaylist, toggleSharedFavorite} from './sharedStore'

const LISTS_SHOWN = 12

export function sharedItemMenu(items: LibraryItem[], context?: LibraryItem[]): MenuItem[] {
  const ids = items.map((item) => item.id)
  const away = items.some((item) => isUnavailable(item.id))
  const why = away ? 'Needs the server' : undefined
  const menu: MenuItem[] = [
    {label: 'Play', icon: 'play', disabled: away, detail: why, onSelect: () => (items.length > 1 ? playAll(items) : playItem(items[0], context ?? items))},
    {label: 'Play next', icon: 'skipNext', disabled: away, detail: why, onSelect: () => playNext(ids)},
    {label: 'Add to queue', icon: 'queue', disabled: away, detail: why, onSelect: () => addToQueue(ids)},
  ]
  if (items.length === 1) {
    const item = items[0]
    menu.push({label: item.favorite ? 'Remove from favorites' : 'Add to favorites', icon: item.favorite ? 'heartFill' : 'heart', onSelect: () => void toggleSharedFavorite(item.id)})
    const lists = getLibrary().playlists.slice(0, LISTS_SHOWN)
    if (lists.length) {
      menu.push('separator', {heading: 'Add to your playlist'})
      for (const list of lists) menu.push({label: list.name, icon: 'playlistAdd', onSelect: () => void addSharedToPlaylist(item.id, list.id, list.name)})
    }
  }
  return menu
}
