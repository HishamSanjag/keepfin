// The player's video list: builds the sections from the library and shows them in the style the person chose.
import {useEffect, useMemo} from 'react'
import {getLibItem, useLibrary} from '../../library/libStore'
import {useVideoPrefs} from '../videoPrefs'
import {VideoListPanel} from './VideoListPanel'
import {VideoListShelf} from './VideoListShelf'
import {buildVideoList, listName} from './videoListData'
import type {LibraryItem} from '../../../shared/library'

/** Keeps `--video-bar-h` on the player as tall as the control bar, so the list always ends above it. */
export function useBarHeight(root: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  useEffect(() => {
    const view = root.current
    const bar = view?.querySelector('.video-bar') as HTMLElement | null
    if (!view || !bar) return
    const set = () => view.style.setProperty('--video-bar-h', `${bar.offsetHeight}px`)
    set()
    const watch = new ResizeObserver(set)
    watch.observe(bar)
    return () => watch.disconnect()
  }, deps)
}

export function VideoList({id, list, nextId, current, contextLength, onPick, onClose}: {id: string; list: readonly string[]; nextId?: string; current?: LibraryItem; contextLength: number; onPick: (id: string) => void; onClose: () => void}) {
  const {listStyle, listSections, panelOpacity} = useVideoPrefs()
  const library = useLibrary()
  const all = useMemo(() => [...library.byId.values()], [library.byId])
  const sections = useMemo(
    () => buildVideoList({list, currentId: id, nextId, name: listName(current, contextLength), byId: getLibItem, all: all, sections: listSections}),
    [list, id, nextId, current?.folder, contextLength, all, listSections],
  )
  const View = listStyle === 'shelf' ? VideoListShelf : VideoListPanel
  // nothing else to switch to yet: the list still opens, and says where its videos come from
  const empty = sections.length ? undefined : 'Other videos you keep show up here, so you can switch without leaving the player.'
  return (
    <div className="video-list-host" data-style={listStyle} style={{['--vl-alpha' as string]: panelOpacity}}>
      <View sections={sections} empty={empty} onPick={onPick} onClose={onClose} />
    </div>
  )
}
