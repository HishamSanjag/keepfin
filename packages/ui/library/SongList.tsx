// The page of one album, artist, playlist or collection: its top (a wide band, a column beside the list, or one small line, as the page's
// View says), its songs, and a filter for the long ones.
import {useEffect, useMemo, useState, type ReactNode} from 'react'
import type {LibraryItem} from '../../shared/library'
import {addToQueue} from '../player/playerStore'
import {playAll} from '../player/play'
import type {PageHandle} from '../media/pageStore'
import {Button, EmptyState} from '../ui/controls'
import {Menu, type MenuItem} from '../ui/Menu'
import {HeroActions, HeroShape} from './Hero'
import {ItemList} from './ItemList'
import {matchesQuery, queryWords} from './model'
import {Toolbar} from './Toolbar'

const FILTER_FROM = 12

export function SongList({
  page,
  items,
  label,
  hero,
  byDisc = false,
  onReorder,
  onRemove,
  selecting,
  onSelectingChange,
  empty,
  extra,
  followButton,
  below,
  heading,
  removedIds,
  menu,
}: {
  page: PageHandle
  items: LibraryItem[]
  label: string
  hero?: ReactNode
  /** Albums with several discs get a "Disc N" heading per disc. */
  byDisc?: boolean
  /** User playlists: called with the full new id order. */
  onReorder?: (ids: string[]) => void
  onRemove?: (ids: string[]) => void
  selecting: boolean
  onSelectingChange: (on: boolean) => void
  empty?: ReactNode
  /** Entries added to the ⋯ menu after `menu` (Keep in sync, Download more, Follow). */
  extra?: MenuItem[]
  /** The artist page's Follow button, shown beside Play and Shuffle. */
  followButton?: ReactNode
  /** Content between the top and the list (an artist's albums). */
  below?: ReactNode
  /** A heading for the list, when something stands above it. */
  heading?: string
  removedIds?: ReadonlySet<string>
  menu?: MenuItem[]
}) {
  const [query, setQuery] = useState('')
  // another album or playlist starts without the filter of the last one
  useEffect(() => setQuery(''), [label])
  const words = useMemo(() => queryWords(query), [query])
  const shown = useMemo(() => (words.length ? items.filter((item) => matchesQuery(item, words)) : items), [items, words])
  const groups = useMemo(() => {
    if (!byDisc) return undefined
    const discs: {label: string; count: number}[] = []
    for (const item of shown) {
      const disc = `Disc ${item.disc || 1}`
      if (discs.at(-1)?.label === disc) discs.at(-1)!.count++
      else discs.push({label: disc, count: 1})
    }
    return discs
  }, [shown, byDisc])
  const numberOf = page.page === 'album' ? (item: LibraryItem) => item.track || undefined : undefined
  const more: MenuItem[] = [...(menu ?? []), ...(extra ?? [])]
  const actions = (
    <>
      <Button variant="primary" icon="play" className="play-big" disabled={!items.length} onClick={() => playAll(items)}>
        Play
      </Button>
      <Button icon="shuffle" disabled={!items.length} onClick={() => playAll(items, true)}>
        Shuffle
      </Button>
      {followButton}
      {!hero && (
        <Button variant="ghost" icon="queue" disabled={!items.length} onClick={() => addToQueue(items.map((item) => item.id))}>
          Add to queue
        </Button>
      )}
      {more.length > 0 && <Menu label={`More actions for ${label}`} items={more} />}
    </>
  )
  const shape = page.list.header
  const top = hero && (
    <HeroShape.Provider value={shape}>
      <HeroActions.Provider value={actions}>{hero}</HeroActions.Provider>
    </HeroShape.Provider>
  )
  if (!items.length)
    return (
      <div className="lib-scroll-pane">
        {top}
        {below}
        {empty}
      </div>
    )
  const tools = (
    <Toolbar
      name={label}
      left={heading && <h3 className="shelf-title">{heading}</h3>}
      search={items.length >= FILTER_FROM ? {value: query, onChange: setQuery, placeholder: `Filter ${label}`} : undefined}
      page={page}
      selection={{selecting, setSelecting: onSelectingChange}}
    />
  )
  const list = (
    <ItemList
      page={page}
      items={shown}
      label={label}
      groups={groups}
      numberOf={numberOf}
      onReorder={words.length ? undefined : onReorder}
      onRemove={onRemove}
      removed={removedIds}
      selecting={selecting}
      onSelectingChange={onSelectingChange}
      header={
        <>
          {shape !== 'side' && top}
          {below}
          {tools}
          {!shown.length && <EmptyState icon="search" title="Nothing matches">Try a different word.</EmptyState>}
        </>
      }
    />
  )
  if (shape !== 'side' || !top) return list
  return (
    <div className="detail-side">
      <div className="detail-side-top">{top}</div>
      {list}
    </div>
  )
}
