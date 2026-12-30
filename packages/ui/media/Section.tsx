// A titled group of items on a page, in one of five shapes: a shelf (one sideways line), a grid, a list with covers, a list of words, or
// tiles. Card widths come from the --card-<kind> variables of the page (useCardSizes); a section never grows past a few rows, the rest
// waits behind See all.
import {useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject} from 'react'
import type {CardKind} from '../../shared/core/layout'
import type {ItemSize, SectionStyle} from '../../shared/core/pages'
import {usePhone} from '../shell/phone'
import {IconButton} from '../ui/controls'

/** Items one section holds; the rest is behind See all. */
export const SECTION_LIMIT = 24
const MAX_ROWS: Record<SectionStyle, number> = {row: 1, grid: 3, list: 4, compact: 6, tiles: 2}
/** A phone fits two tiles beside each other, so it shows more rows of them. */
const PHONE_TILES = 4

/** What an item draws in a section: a card, a row with its cover, a line of words or a small tile. */
export type Shape = 'card' | 'row' | 'line' | 'tile'
const shapes: Record<SectionStyle, Shape> = {row: 'card', grid: 'card', list: 'row', compact: 'line', tiles: 'tile'}

type FrameProps = {
  id: string
  title: string
  count?: number
  blurb?: string
  seeAllLabel?: string
  onSeeAll?: () => void
  tools?: ReactNode
  children: ReactNode
}

/** The heading and body of a section whose body is not a list of cards (Downloading now, the new-releases card, the spaces). */
export function SectionFrame({id, title, count, blurb, seeAllLabel, onSeeAll, tools, children}: FrameProps) {
  return (
    <section className="media-section" data-section={id} aria-label={title}>
      <header className="shelf-head">
        <div className="shelf-heading">
          <h3 className="shelf-title">
            {onSeeAll ? (
              <button type="button" className="shelf-link" tabIndex={-1} aria-hidden="true" onClick={onSeeAll}>
                {title}
              </button>
            ) : (
              title
            )}
            {onSeeAll && <span className="sr-only">{title}</span>}
            {count !== undefined && <span className="shelf-count tabular"> {count.toLocaleString()}</span>}
          </h3>
          {blurb && <p className="muted small">{blurb}</p>}
        </div>
        <div className="section-tools">
          {tools}
          {onSeeAll && (
            <button type="button" className="see-all" onClick={onSeeAll} aria-label={seeAllLabel ?? `See all ${title}`}>
              See all
            </button>
          )}
        </div>
      </header>
      {children}
    </section>
  )
}

/** Pages a row by its visible width; the buttons stop at the ends so there is no scrolling into empty space. */
function useRowPager(count: number) {
  const row = useRef<HTMLDivElement>(null)
  const [reach, setReach] = useState({start: true, end: true})
  const measure = useCallback(() => {
    const el = row.current
    if (el)
      setReach({
        start: el.scrollLeft < 1,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
      })
  }, [])
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure, {passive: true})
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [measure, count])
  const page = (direction: -1 | 1) =>
    row.current?.scrollBy({
      left: direction * row.current.clientWidth * 0.9,
      behavior: 'smooth',
    })
  return {row, reach, page}
}

/** Hides what is past the last allowed row of a wrapping body. */
function useMaxRows(body: RefObject<HTMLDivElement | null>, count: number, rows: number) {
  useLayoutEffect(() => {
    const el = body.current
    if (!el || !count) return
    const trim = () => {
      const items = Array.from(el.children) as HTMLElement[]
      items.forEach((item) => (item.hidden = false))
      const tops = [...new Set(items.map((item) => item.offsetTop))].sort((a, b) => a - b)
      const cutoff = tops[rows]
      if (cutoff !== undefined) items.forEach((item) => (item.hidden = item.offsetTop >= cutoff))
    }
    trim()
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      trim()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [body, count, rows])
}

type SectionProps<T> = {
  id: string
  title: string
  count?: number
  blurb?: string
  kind: CardKind
  items: readonly T[]
  itemKey: (item: T) => string
  renderItem: (item: T, index: number, shape: Shape) => ReactNode
  style?: SectionStyle
  size?: ItemSize
  onSeeAll?: () => void
  seeAllLabel?: string
  /** Shown instead of the items while there are none; without it an empty section does not show. */
  empty?: ReactNode
}

/** A titled list of items of one kind. */
export function Section<T>({id, title, count, blurb, kind, items, itemKey, renderItem, style = 'row', size = 'm', onSeeAll, seeAllLabel, empty}: SectionProps<T>) {
  const wrap = useRef<HTMLDivElement>(null)
  const isRow = style === 'row'
  const phone = usePhone()
  const shown = items.slice(0, SECTION_LIMIT)
  const {row, reach, page} = useRowPager(isRow ? shown.length : 0)
  useMaxRows(wrap, isRow ? 0 : shown.length, phone && style === 'tiles' ? PHONE_TILES : MAX_ROWS[style])
  if (!items.length && !empty) return null
  const pager = isRow && !phone && items.length > 0 && !(reach.start && reach.end) && (
    <span className="shelf-pager">
      <IconButton icon="chevronLeft" size="sm" label={`Earlier in ${title}`} disabled={reach.start} onClick={() => page(-1)} />
      <IconButton icon="chevron" size="sm" label={`Later in ${title}`} disabled={reach.end} onClick={() => page(1)} />
    </span>
  )
  return (
    <SectionFrame id={id} title={title} count={count} blurb={blurb} onSeeAll={onSeeAll} seeAllLabel={seeAllLabel} tools={pager}>
      {items.length ? (
        <div ref={isRow ? row : wrap} className={`section-body section-${style}`} data-kind={kind} data-size={size} role="list" aria-label={title}>
          {shown.map((item, index) => (
            <div key={itemKey(item)} role="listitem" className="section-item">
              {renderItem(item, index, shapes[style])}
            </div>
          ))}
        </div>
      ) : (
        empty
      )}
    </SectionFrame>
  )
}
