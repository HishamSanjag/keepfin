import {isCommandKey} from '../platformWords'
import {useVirtualizer} from '@tanstack/react-virtual'
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode} from 'react'
import {cardSize, fitCards, type CardKind} from '../../shared/core/layout'
import type {ItemSize} from '../../shared/core/pages'
import {useCardPrefs} from '../media/cardStore'
import {JumpStrip, type Jump} from './JumpStrip'

export type CellState = {index: number; focused: boolean; tabIndex: 0 | -1}

/** A heading over `count` items in a row (a month of photos); the headings of a list together cover all its items. */
export type Group = {label: string; count: number}
const HEADING = 40
const NARROW = 520

/** One line of title or info under a card, in px; the Text setting takes them away. */
const TEXT_LINE = 20
const textHeight = (full: number, text: 'full' | 'title' | 'none') => (text === 'full' ? full : text === 'title' ? Math.max(0, full - TEXT_LINE) : 0)

/**
 * A virtualised list or grid with one tab stop and arrow-key navigation (roving focus). Cells render their main
 * control with `data-focus` and the given tabIndex; everything else in a cell stays out of the tab order and is
 * reachable from the item's context menu.
 */
export function VirtualCollection({
  count,
  mode,
  rowHeight,
  cardKind = 'square',
  cellAspect = 1,
  cellExtra = 56,
  gap = 16,
  size = 'm',
  groups,
  jumps,
  head,
  keyOf,
  renderCell,
  header,
  label,
  className = '',
  onContextKey,
  focusable,
  onSelectAll,
}: {
  count: number
  mode: 'list' | 'grid'
  /** List row height in px. */
  rowHeight: number
  /** Grid: the kind of card, whose width follows the Card size setting. */
  cardKind?: CardKind
  /** Grid: height of the media part as a fraction of the cell width. */
  cellAspect?: number
  /** Grid: px of text under the media part. */
  cellExtra?: number
  gap?: number
  /** S, M or L: the cards of this list, on top of the person's Card size. */
  size?: ItemSize
  groups?: readonly Group[]
  /** Where the strip at the right can jump to: letters, or months and years. */
  jumps?: readonly Jump[]
  /** The names of the columns; they stay in view while the list scrolls. */
  head?: ReactNode
  keyOf: (index: number) => string
  renderCell: (state: CellState) => ReactNode
  header?: ReactNode
  label: string
  className?: string
  /** Called for the Menu key / Shift+F10 on the focused cell. */
  onContextKey?: (index: number, anchor: DOMRect) => void
  /** Cells that cannot take focus (section headings) are skipped by the arrow keys. */
  focusable?: (index: number) => boolean
  /** Ctrl+A (Cmd+A) while focus is inside the list, including its header: select everything the list shows. */
  onSelectAll?: () => void
}) {
  const {scale, text} = useCardPrefs()
  const scroller = useRef<HTMLDivElement>(null)
  const headerBox = useRef<HTMLDivElement>(null)
  const headBox = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [margin, setMargin] = useState(0)
  const [focusIndex, setFocusIndex] = useState(0)
  const pendingFocus = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const read = () => {
      const {paddingLeft, paddingRight} = getComputedStyle(el)
      setWidth(Math.max(0, el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const boxes = [headerBox.current, headBox.current].filter((el): el is HTMLDivElement => !!el)
    const read = () => setMargin(boxes.reduce((sum, el) => sum + el.offsetHeight, 0))
    read()
    if (!boxes.length) return
    const observer = new ResizeObserver(read)
    boxes.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [!!header, !!head])

  const inner = width
  const fit = fitCards(inner, cardSize(cardKind, inner, scale, size), gap)
  // a phone's width never changes, so there the cards fill it: at least two beside each other, three photos, or one large video
  const narrow = mode === 'grid' && inner > 0 && inner < NARROW
  const cols = mode === 'list' ? 1 : narrow ? Math.max(gap < 8 ? 3 : cardKind === 'video' && size === 'l' ? 1 : 2, fit.columns) : fit.columns
  const cellWidth = mode === 'list' ? inner : narrow ? Math.floor((inner - gap * (cols - 1)) / cols) : Math.min(inner, fit.width)
  // the room left over goes into the gaps, a little; the cards keep their size
  const between = cols > 1 ? Math.min(gap < 8 ? gap : gap + 10, Math.floor((inner - cols * cellWidth) / (cols - 1))) : gap
  const rowH = mode === 'list' ? rowHeight : Math.round(cellWidth * cellAspect + textHeight(cellExtra, text) + gap)
  // with headings the rows are written out; without, a row is found by counting, however long the list is
  const layout = useMemo(() => {
    if (!groups?.length) return undefined
    const out: ({heading: string} | {first: number; last: number})[] = []
    let first = 0
    for (const group of groups) {
      out.push({heading: group.label})
      for (let at = 0; at < group.count; at += cols) out.push({first: first + at, last: first + Math.min(group.count, at + cols)})
      first += group.count
    }
    return out
  }, [groups, cols])
  const rows = layout ? layout.length : Math.ceil(count / cols)
  const cellsOf = (row: number) => {
    const entry = layout?.[row]
    return entry ? ('heading' in entry ? undefined : entry) : {first: row * cols, last: Math.min(count, (row + 1) * cols)}
  }
  const rowOf = (index: number) => (layout ? Math.max(0, layout.findIndex((entry) => 'first' in entry && index >= entry.first && index < entry.last)) : Math.floor(index / cols))

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => scroller.current,
    estimateSize: (row) => (layout && 'heading' in layout[row] ? HEADING : rowH || 1),
    overscan: 6,
    scrollMargin: margin,
  })
  useEffect(() => {
    virtualizer.measure()
  }, [rowH, rows, layout, virtualizer])

  const focusCell = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(count - 1, index))
      setFocusIndex(clamped)
      pendingFocus.current = clamped
      virtualizer.scrollToIndex(rowOf(clamped), {align: 'auto'})
    },
    [count, cols, layout, virtualizer],
  )
  // After the target row has rendered, move DOM focus to its control.
  useEffect(() => {
    if (pendingFocus.current === null) return
    const target = scroller.current?.querySelector<HTMLElement>(`[data-idx="${pendingFocus.current}"] [data-focus]`)
    if (target) {
      target.focus({preventScroll: true})
      pendingFocus.current = null
    }
  })
  useEffect(() => {
    if (focusIndex >= count && count > 0) setFocusIndex(count - 1)
    else if (focusable && count > 0 && !focusable(focusIndex)) {
      for (let i = 0; i < count; i++)
        if (focusable(i)) {
          setFocusIndex(i)
          break
        }
    }
  }, [count, focusIndex, focusable])

  function onKeyDown(event: KeyboardEvent) {
    if ((event.target as HTMLElement).closest('input, textarea, select')) return
    if (onSelectAll && isCommandKey(event) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      onSelectAll()
      return
    }
    const current = Number((event.target as HTMLElement).closest('[data-idx]')?.getAttribute('data-idx') ?? focusIndex)
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight || 400) / Math.max(1, rowH))) * cols
    let target: number | undefined
    switch (event.key) {
      case 'ArrowDown':
        target = current + cols
        break
      case 'ArrowUp':
        target = current - cols
        break
      case 'ArrowRight':
        if (mode === 'grid') target = current + 1
        break
      case 'ArrowLeft':
        if (mode === 'grid') target = current - 1
        break
      case 'Home':
        target = 0
        break
      case 'End':
        target = count - 1
        break
      case 'PageDown':
        target = current + page
        break
      case 'PageUp':
        target = current - page
        break
      case 'ContextMenu':
      case 'F10':
        if (event.key === 'ContextMenu' || event.shiftKey) {
          const cell = scroller.current?.querySelector<HTMLElement>(`[data-idx="${current}"]`)
          if (cell && onContextKey) {
            event.preventDefault()
            onContextKey(current, cell.getBoundingClientRect())
          }
        }
        return
    }
    if (target === undefined) return
    event.preventDefault()
    if (focusable) {
      const step = target >= current ? 1 : -1
      while (target >= 0 && target < count && !focusable(target)) target += step
    }
    if (target >= 0 && target < count) focusCell(target)
    else if (target < 0 && current > 0) focusCell(0)
    else if (target >= count && current < count - 1) focusCell(count - 1)
  }

  const items = virtualizer.getVirtualItems()
  const seen = items.length ? (cellsOf(items[Math.min(items.length - 1, Math.floor(items.length / 3))].index)?.first ?? 0) : 0
  const list = (
    <div ref={scroller} className={`vc-scroll ${className}`} onKeyDown={onKeyDown}
      onFocus={(event) => {
        const at = (event.target as HTMLElement).closest('[data-idx]')?.getAttribute('data-idx')
        if (at != null && Number(at) !== focusIndex) setFocusIndex(Number(at))
      }}
      data-mode={mode}
      data-size={size}
      data-card-text={text}
    >
      {header && (
        <div ref={headerBox} className="vc-header">
          {header}
        </div>
      )}
      {head && (
        <div ref={headBox} className="vc-head">
          {head}
        </div>
      )}
      <div role="list" aria-label={label} className="vc-body" style={{height: virtualizer.getTotalSize() - margin, ['--vc-gap' as string]: `${gap}px`}}>
        {rowH > 0 &&
          items.map((row) => {
            const range = cellsOf(row.index)
            if (!range)
              return (
                <h3 key={row.key} className="vc-heading" style={{height: HEADING, transform: `translateY(${row.start - margin}px)`}}>
                  {(layout![row.index] as {heading: string}).heading}
                </h3>
              )
            const cells = []
            for (let i = range.first; i < range.last; i++)
              cells.push(
                <div key={keyOf(i)} role="listitem" aria-setsize={count} aria-posinset={i + 1} data-idx={i} className="vc-cell">
                  {renderCell({index: i, focused: i === focusIndex, tabIndex: i === focusIndex ? 0 : -1})}
                </div>,
              )
            return (
              <div
                key={row.key}
                className={`vc-row vc-row-${mode}`}
                style={{
                  height: rowH,
                  transform: `translateY(${row.start - margin}px)`,
                  gridTemplateColumns: mode === 'grid' ? `repeat(${cols}, ${cellWidth}px)` : undefined,
                  columnGap: mode === 'grid' ? between : undefined,
                }}
              >
                {cells}
              </div>
            )
          })}
      </div>
    </div>
  )
  // the wrapper is always there, so the strip coming or going never rebuilds the list
  return (
    <div className="vc-frame">
      {list}
      {jumps && jumps.length > 2 && <JumpStrip jumps={jumps} at={seen} onJump={(index) => virtualizer.scrollToIndex(rowOf(index), {align: 'start'})} />}
    </div>
  )
}
