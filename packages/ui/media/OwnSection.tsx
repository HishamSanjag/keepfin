// A section a person added from something of their own: a playlist, a downloaded collection, a space or a smart playlist.
import {useMemo} from 'react'
import type {LibraryItem} from '../../shared/library'
import type {ItemSize, SectionStyle} from '../../shared/core/pages'
import {setLibView, type LibView} from '../library/libNav'
import {isSong, useLibrary, useLibrarySettings} from '../library/libStore'
import {smartItems, sortItems, type SmartId} from '../library/model'
import {useSmartMatches} from '../library/spacesModel'
import {navigate} from '../nav'
import {ItemSection} from './ItemSection'
import {useSectionName} from './sectionNames'

const videosFirst = (items: LibraryItem[]) => items.length > 0 && items.filter((item) => item.kind === 'video' && !isSong(item)).length * 2 >= items.length

export function OwnSection({id, style, size}: {id: string; style: SectionStyle; size: ItemSize}) {
  const [kind, ...rest] = id.split(':')
  const key = rest.join(':')
  const lib = useLibrary()
  const settings = useLibrarySettings()
  const name = useSectionName('home')(id)
  const space = kind === 'space' ? settings?.spaces.find((entry) => entry.id === key) : undefined
  const smart = useSmartMatches(space?.type === 'smart' ? space : undefined)
  const {items, view} = useMemo((): {items: LibraryItem[]; view?: LibView} => {
    if (kind === 'playlist' || kind === 'collection') {
      const list = [...lib.playlists, ...lib.downloaded].find((entry) => entry.id === key)
      const held = (list?.itemIds ?? []).map((item) => lib.byId.get(item)).filter((item): item is LibraryItem => !!item)
      return {items: held, view: {type: kind, id: key}}
    }
    if (kind === 'smart') return {items: smartItems(key as SmartId, lib.snapshot.items.filter(isSong)), view: {type: 'smart', id: key as SmartId}}
    if (kind === 'space') return {items: sortItems(space?.type === 'smart' ? smart : (lib.bySpace.get(key) ?? []), 'added'), view: {type: 'space', id: key}}
    if (kind === 'artist') return {items: lib.snapshot.items.filter((item) => isSong(item) && (item.artist || item.albumArtist) === key), view: undefined}
    return {items: []}
  }, [kind, key, lib, space, smart])
  if (!name) return null
  return <ItemSection id={id} title={name} kind={videosFirst(items) ? 'video' : 'square'} items={items} style={style} size={size} onSeeAll={view && (() => (setLibView(view), navigate('Library')))} />
}
