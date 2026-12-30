// The one list of things that open (albums, artists, playlists, collections): cards, rows or lines of words as the page's View says, with
// selection, where choosing a tile chooses everything in it.
import {useMemo, type ReactNode} from 'react'
import type {LibraryItem} from '../../shared/library'
import type {PageHandle} from '../media/pageStore'
import {nameJumps} from './arrange'
import {OpenCard, OpenRow} from './cells'
import {useTileSelection} from './controller'
import {useMeasures} from './measures'
import {SelectionBar} from './Toolbar'
import {VirtualCollection} from './VirtualCollection'

export type OpenEntry = {
  key: string
  title: string
  sub?: string
  /** The number at the end of a row ("12 songs"); a card does not show it. */
  detail?: string
  art: string[]
  icon?: string
  label?: string
  /** What a selection of this tile acts on; without any it is an action ("New playlist") and cannot be chosen. */
  items: LibraryItem[]
  onOpen: () => void
  menu?: () => ReactNode
  follow?: ReactNode
  note?: ReactNode
}

export function OpenList({
  page,
  entries,
  label,
  noun,
  round,
  safe,
  header,
  under = 0,
  selecting,
  onSelectingChange,
}: {
  page: PageHandle
  entries: readonly OpenEntry[]
  label: string
  /** What one is called in the selection bar. */
  noun: string
  round?: boolean
  /** Hides the actions that destroy files (a playlist is a list of songs, not a folder to wipe). */
  safe?: boolean
  header?: ReactNode
  /** Extra room under a card (a Follow button). */
  under?: number
  selecting: boolean
  onSelectingChange: (on: boolean) => void
}) {
  const {list} = page
  const measure = useMeasures(list.size)
  const grid = list.style === 'grid'
  const line = list.style === 'compact'
  const picked = useTileSelection(
    entries.filter((entry) => entry.items.length).map(({key, items}) => ({key, items})),
    {selecting, onSelectingChange},
  )
  const jumps = useMemo(() => (list.sort === 'title' ? nameJumps(entries.map((entry) => entry.title)) : undefined), [entries, list.sort])
  return (
    <VirtualCollection
      count={entries.length}
      mode={grid ? 'grid' : 'list'}
      rowHeight={line ? measure.line : measure.row + 4}
      cardKind={round ? 'round' : 'square'}
      cellAspect={1}
      cellExtra={measure.text + under}
      gap={measure.gap}
      size={list.size}
      jumps={jumps}
      label={label}
      onSelectAll={picked.total ? picked.selectAll : undefined}
      header={
        <>
          {header}
          <SelectionBar
            selection={{selecting: picked.selecting, selected: new Set(picked.ids), setSelecting: () => {}, clear: picked.clear, selectAll: picked.selectAll, toggle: () => {}}}
            total={picked.total}
            tiles={{noun, count: picked.count, total: picked.total, ids: picked.ids, selectAll: picked.selectAll, clear: picked.clear, safe}}
          />
        </>
      }
      keyOf={(index) => entries[index].key}
      renderCell={(state) => {
        const {key, items, detail, ...entry} = entries[state.index]
        const select = items.length ? picked.forTile(key) : undefined
        return grid ? <OpenCard {...entry} state={state} kind={round ? 'round' : 'square'} select={select} /> : <OpenRow {...entry} state={state} round={round} line={line} detail={detail} select={select} />
      }}
    />
  )
}
