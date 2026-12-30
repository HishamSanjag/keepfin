// The sections of Home, the Library, an artist and the search page, in the saved order. A page is finished and locked; "Customize" opens
// the panel at the right (CustomizePanel.tsx) and every section here can then be picked, dragged and hidden in place.
import {Fragment, useState, type DragEvent, type ReactNode} from 'react'
import {isOwnSection, moveSection, toggleSection, type ItemSize, type PageId, type SectionStyle} from '../../shared/core/pages'
import {Button, IconButton} from '../ui/controls'
import {PhoneBarActions} from '../shell/phoneBar'
import {Icon} from '../ui/Icon'
import {pickSection, startCustomizing, useArranging} from './customize'
import {dropsAfter} from './dropPosition'
import {OwnSection} from './OwnSection'
import {usePage} from './pageStore'
import {useSectionName} from './sectionNames'

/** How one section draws itself in its saved shape; nothing to show gives null. */
export type SectionViews = Record<string, (style: SectionStyle, size: ItemSize) => ReactNode>

/** The words "Locked" and the button beside them, in the page's header. */
export function CustomizeButton({page, name, phone = false}: {page: PageId; name: string; phone?: boolean}) {
  const arranging = !!useArranging(page)
  // the panel has its own Done
  if (arranging) return null
  if (phone)
    return (
      <PhoneBarActions>
        <button type="button" className="icon-btn phone-bar-btn" aria-label={`Customize ${name}`} onClick={() => startCustomizing(page, name, true)}>
          <Icon name="edit" size={22} />
        </button>
      </PhoneBarActions>
    )
  return (
    <>
      <span className="locked-mark" title="Nothing on this page moves until you customize it">
        <Icon name="lock" size={13} />
        <span>Locked</span>
      </span>
      <Button size="sm" variant="secondary" icon="edit" aria-label={`Customize ${name}`} onClick={() => startCustomizing(page, name, phone)}>
        Customize
      </Button>
    </>
  )
}

export function PageSections({page: id, phone = false, views}: {page: PageId; phone?: boolean; views: SectionViews}) {
  const page = usePage(id, phone)
  const arranging = useArranging(id)
  const nameOf = useSectionName(id)
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<{id: string; after: boolean}>()
  const {sections} = page.state
  const draw = (section: (typeof sections)[number]) => (isOwnSection(section.id) ? <OwnSection id={section.id} style={section.style} size={section.size} /> : (views[section.id]?.(section.style, section.size) ?? null))
  if (!arranging) return <>{sections.filter((section) => section.visible).map((section) => <Fragment key={section.id}>{draw(section)}</Fragment>)}</>

  const end = () => {
    setDragging(undefined)
    setOver(undefined)
  }
  const half = (event: DragEvent<HTMLElement>) => dropsAfter(event.clientY, event.currentTarget.getBoundingClientRect())
  return (
    <>
      {sections.map((section) => {
        const name = nameOf(section.id)
        if (!name) return null
        const drop = dragging && dragging !== section.id && over?.id === section.id ? (over.after ? ' drop-after' : ' drop-before') : ''
        return (
          <div
            key={section.id}
            className={`edit-slot${section.visible ? '' : ' is-hidden'}${arranging.section === section.id ? ' is-picked' : ''}${dragging === section.id ? ' is-dragging' : ''}${drop}`}
            data-slot={section.id}
            onDragOver={(event) => {
              if (!dragging) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              const after = half(event)
              if (over?.id !== section.id || over.after !== after) setOver({id: section.id, after})
            }}
            onDrop={(event) => {
              if (!dragging) return
              event.preventDefault()
              const after = half(event)
              page.edit((now) => moveSection(now, phone, dragging, section.id, after))
              end()
            }}
          >
            <div
              className="edit-slot-bar"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-keepfin-section', section.id)
                setDragging(section.id)
              }}
              onDragEnd={end}
            >
              <Icon name="drag" size={14} />
              <button type="button" className="edit-slot-name" aria-pressed={arranging.section === section.id} onClick={() => pickSection(section.id)}>
                {name}
              </button>
              <IconButton icon={section.visible ? 'eye' : 'eyeOff'} size="sm" label={`${section.visible ? 'Hide' : 'Show'} ${name} on the page`} onClick={() => page.edit((now) => toggleSection(now, phone, section.id))} />
            </div>
            {/* the page's own buttons rest while it is arranged */}
            {section.visible && (
              <div className="edit-slot-body" inert>
                {draw(section) || <p className="muted small">Nothing to show here yet.</p>}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
