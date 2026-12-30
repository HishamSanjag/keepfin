// The one list of library items: a table, rows, lines of words or cards, as the page's View says, with selection, the strip to jump along,
// headings (discs, months) and, for a playlist in its own order, dragging. The page gives the items in their own order; sorting happens here.
import {useMemo, useRef, useState, type KeyboardEvent, type ReactNode} from 'react'
import type {LibraryItem} from '../../shared/library'
import type {CardKind} from '../../shared/core/layout'
import {fittingColumns, pageChoices, type ColumnId} from '../../shared/core/pages'
import type {PageHandle} from '../media/pageStore'
import {Icon} from '../ui/Icon'
import {useElementWidth} from '../ui/useElementWidth'
import {arrangeItems, jumpsOf, monthsOf} from './arrange'
import {CollectionContext, FileRow, ItemCard, SongRow} from './cells'
import {useCollectionController} from './controller'
import {isSong} from './libStore'
import {useMeasures} from './measures'
import {TableHead, tableColumns, tableStyle} from './rows'
import {SelectionBar} from './Toolbar'
import {VirtualCollection, type Group} from './VirtualCollection'

type Props = {
  page: PageHandle
  items: LibraryItem[]
  label: string
  header?: ReactNode
  /** The shape of the cards: videos are 16:9, everything else a square, unless said. */
  card?: CardKind
  selecting: boolean
  onSelectingChange: (on: boolean) => void
  /** Headings over the list in its own order (the discs of an album). */
  groups?: Group[]
  /** Song numbers that are not the place in the list (an album's track numbers). */
  numberOf?: (item: LibraryItem) => number | undefined
  /** Playlists of the person's own: called with the full new order. */
  onReorder?: (ids: string[]) => void
  onRemove?: (ids: string[]) => void
  /** Collection items gone from the source: dimmed, with a note. */
  removed?: ReadonlySet<string>
  /** Months over a list by date (photos). */
  byMonth?: boolean
  /** Tiles above the list that are chosen with it (the folders of a space). */
  also?: {ids: string[]; count: number; total: number; selectAll: () => void; clear: () => void}
}

/** What a table's row holds beside its title and columns: the number, the row's own buttons, the space between and at the ends. */
const BESIDE = 36 + 64 + 24 + 16
const LEAST_TITLE = 180

const mostlyVideos = (items: readonly LibraryItem[]) => items.length > 0 && items.filter((item) => item.kind === 'video' && !isSong(item)).length * 2 >= items.length

export function ItemList({page, items, label, header, card, selecting, onSelectingChange, groups, numberOf, onReorder, onRemove, removed, byMonth, also}: Props) {
  const {list} = page
  const box = useRef<HTMLDivElement>(null)
  const width = useElementWidth(box, '.vc-scroll')
  const measure = useMeasures(list.size)
  const ordered = useMemo(() => arrangeItems(items, list), [items, list.sort, list.reverse])
  const ownOrder = list.sort === 'order' && !list.reverse
  const controller = useCollectionController(ordered, {selecting, onSelectingChange, onRemoveFromPlaylist: onRemove, removed})
  const jumps = useMemo(() => jumpsOf(ordered, list.sort), [ordered, list.sort])
  const months = useMemo(() => (byMonth && list.sort === 'added' && list.style === 'grid' ? monthsOf(ordered) : undefined), [ordered, byMonth, list.sort, list.style])
  const wide = useMemo(() => mostlyVideos(items), [items])
  const kind: CardKind = card ?? (wide ? 'video' : 'square')
  const grid = list.style === 'grid'
  const table = list.style === 'table'
  const line = list.style === 'compact'
  const lead = !wide
  const reorder = onReorder && ownOrder && !grid ? onReorder : undefined

  const choices = pageChoices(page.page, page.phone)
  const columns = useMemo(() => {
    if (!table || !width) return []
    const fit = fittingColumns(list.columns, width - BESIDE, LEAST_TITLE)
    return fit.map((id) => choices.columns.find((column) => column.id === id)!).filter(Boolean)
  }, [table, width, list.columns, choices])
  const ids = useMemo<ColumnId[]>(() => columns.map((column) => column.id), [columns])
  const tracks = tableColumns(columns, lead || selecting)

  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const move = (from: number, to: number) => {
    if (!reorder || from === to || to < 0 || to >= ordered.length) return
    const next = ordered.map((item) => item.id)
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    reorder(next)
  }
  const stepRow = (event: KeyboardEvent) => {
    if (!reorder || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    const at = (event.target as HTMLElement).closest('[data-idx]')?.getAttribute('data-idx')
    if (at == null) return
    event.preventDefault()
    event.stopPropagation()
    const to = Number(at) + (event.key === 'ArrowUp' ? -1 : 1)
    move(Number(at), to)
    // keep the focus on the moved song after the list updates
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-idx="${to}"] [data-focus]`)?.focus())
  }

  const selectAll = () => (controller.selection.selectAll(), also?.selectAll())

  const draw = (index: number, state: {index: number; focused: boolean; tabIndex: 0 | -1}) => {
    const item = ordered[index]
    if (grid) return <ItemCard id={item.id} state={state} kind={kind} />
    const props = {id: item.id, state, line, columns: table ? ids : undefined}
    return wide && !isSong(item) ? <FileRow {...props} lead={false} /> : <SongRow {...props} plain={page.page === 'album'} lead={lead} number={ownOrder ? numberOf?.(item) : undefined} />
  }
  return (
    <CollectionContext.Provider value={controller.api}>
      <div className="list-host" ref={box} data-style={list.style} style={table ? tableStyle(tracks) : undefined} onKeyDownCapture={stepRow}>
        <VirtualCollection
          count={ordered.length}
          mode={grid ? 'grid' : 'list'}
          rowHeight={line ? measure.line : wide ? measure.file : measure.row}
          cardKind={kind === 'photo' ? 'square' : kind}
          cellAspect={kind === 'video' ? 0.5625 : 1}
          cellExtra={kind === 'photo' ? 0 : kind === 'video' ? measure.videoText : measure.text}
          gap={kind === 'photo' ? 4 : measure.gap}
          size={list.size}
          groups={months ?? (ownOrder ? groups : undefined)}
          jumps={jumps}
          label={label}
          header={
            <>
              {header}
              <SelectionBar
                selection={controller.selection}
                total={ordered.length}
                onRemoveFromPlaylist={onRemove}
                tiles={
                  also && {
                    noun: 'item',
                    count: controller.selection.selected.size + also.count,
                    total: ordered.length + also.total,
                    ids: [...new Set([...controller.selection.selected, ...also.ids])],
                    selectAll,
                    clear: () => (controller.selection.clear(), also.clear()),
                  }
                }
              />
            </>
          }
          head={table && ordered.length > 0 ? <TableHead columns={columns} lead={lead || selecting} sorts={choices.sorts.map((sort) => sort.id)} sort={list.sort} reverse={list.reverse} onSort={page.setSort} /> : undefined}
          onSelectAll={ordered.length ? selectAll : undefined}
          keyOf={(index) => ordered[index].id}
          onContextKey={(index, rect) => controller.openMenuFor(index, rect)}
          renderCell={(state) =>
            reorder ? (
              <div
                className={`reorder-cell${dropAt === state.index && dragFrom !== null && dragFrom !== state.index ? (dragFrom < state.index ? ' drop-after' : ' drop-before') : ''}`}
                onDragOver={(event) => {
                  if (dragFrom === null) return
                  event.preventDefault()
                  setDropAt(state.index)
                }}
                onDrop={(event) => {
                  if (dragFrom === null) return
                  event.preventDefault()
                  move(dragFrom, state.index)
                  setDragFrom(null)
                  setDropAt(null)
                }}
              >
                <span
                  className="drag-handle"
                  draggable
                  title="Drag to reorder"
                  aria-hidden="true"
                  onDragStart={(event) => {
                    event.stopPropagation()
                    event.dataTransfer.setData('text/plain', ordered[state.index].id)
                    event.dataTransfer.effectAllowed = 'move'
                    setDragFrom(state.index)
                  }}
                  onDragEnd={() => {
                    setDragFrom(null)
                    setDropAt(null)
                  }}
                >
                  <Icon name="drag" size={16} />
                </span>
                {draw(state.index, state)}
              </div>
            ) : (
              draw(state.index, state)
            )
          }
        />
        {controller.menuNode}
      </div>
    </CollectionContext.Provider>
  )
}
