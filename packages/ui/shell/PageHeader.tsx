// The one page header: where the page belongs (links to its parents), one h1, a line of facts and the page's actions (at most two buttons
// and a ⋯ menu, one of them primary). An album, artist or playlist passes its cover and the `shape` the person chose for it.
import type {ReactNode} from 'react'
import type {HeaderStyle} from '../../shared/core/pages'
import {canGoBack, goBack} from '../history'
import {PhoneBarTitle} from './phoneBar'

export type Crumb = {label: string; onSelect?: () => void}

/** One step back: the history, or the nearest parent when there is none. */
function stepBack(items: Crumb[], onBack?: () => void) {
  if (onBack) return onBack()
  if (canGoBack()) return goBack()
  ;[...items].reverse().find((item) => item.onSelect)?.onSelect?.()
}

/** Every parent is a link; Back itself is in the top bar. */
export function PageCrumbs({items}: {items: Crumb[]}) {
  if (!items.length) return null
  return (
    <nav className="page-crumbs" aria-label="Breadcrumb">
      <ol>
        {items.map((item, index) => (
          <li key={`${index}-${item.label}`}>
            {index > 0 && (
              <span className="crumb-sep" aria-hidden="true">
                ›
              </span>
            )}
            {item.onSelect ? (
              <button type="button" className="crumb-link" onClick={item.onSelect}>
                {item.label}
              </button>
            ) : (
              <span>{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function PageHeader({
  title,
  caption,
  crumbs,
  actions,
  art,
  kicker,
  shape,
  children,
  label,
  onBack,
}: {
  title: ReactNode
  caption?: ReactNode
  crumbs?: Crumb[]
  /** Replaces the back arrow's history step, for views the history does not record. */
  onBack?: () => void
  actions?: ReactNode
  /** Detail pages: the cover, or a mosaic. */
  art?: ReactNode
  /** What it is, over the title: "Album", "Playlist". */
  kicker?: string
  shape?: HeaderStyle
  /** Extra rows under the caption and actions (a collection's follow card). */
  children?: ReactNode
  /** Accessible name of the header region, when the title alone is not enough. */
  label?: string
}) {
  return (
    <section className={`page-header${art ? ' has-art' : ''}`} data-shape={art ? shape : undefined} aria-label={label}>
      {/* one parent alone is what the sidebar shows already */}
      {crumbs && crumbs.length > 1 && <PageCrumbs items={crumbs} />}
      {crumbs && <PhoneBarTitle title={title} onBack={() => stepBack(crumbs, onBack)} />}
      <div className="page-header-main">
        {art && <div className="page-art">{art}</div>}
        <div className="page-titles">
          {kicker && <p className="page-kicker">{kicker}</p>}
          <h1 className="page-title">{title}</h1>
          {caption && <p className="page-caption tabular">{caption}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
