// Customize: the panel at the right while Home, the Library, an artist or the search page is arranged. The page beside it shows every
// change at once. Sections are moved by their handle (drag, or the arrow keys), hidden with the eye, opened for their shape and size,
// and added from the person's own playlists, spaces and collections.
import {useEffect, useRef, useState, type DragEvent, type KeyboardEvent} from 'react'
import {addSection, isOwnSection, moveSection, removeSection, sectionStyles, sizeSection, stepSection, styleSection, toggleSection, type SectionPref} from '../../shared/core/pages'
import {isCommandKey, shortcut} from '../platformWords'
import {Button, IconButton} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {CardSizeSlider, CardTextChoice} from './CardControls'
import {SizeChoice, StyleChoice} from './choices'
import {pickSection, stopCustomizing, useCustomizing, type Customizing} from './customize'
import {dropsAfter} from './dropPosition'
import {usePage, type PageHandle} from './pageStore'
import {useOwnChoices, useSectionName} from './sectionNames'

function Row({page, section, name, open, drag}: {page: PageHandle; section: SectionPref; name: string; open: boolean; drag: ReturnType<typeof useDrag>}) {
  const {phone} = page
  const styles = sectionStyles(page.page, section.id)
  const press = (event: KeyboardEvent<HTMLButtonElement>) => {
    const delta = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (!delta) return
    event.preventDefault()
    const handle = event.currentTarget
    page.edit((now) => stepSection(now, phone, section.id, delta))
    // moving the row can drop the focus; the next frame puts it back
    requestAnimationFrame(() => handle.focus())
  }
  const own = isOwnSection(section.id)
  return (
    <li className={`cz-row${section.visible ? '' : ' is-hidden'}${open ? ' is-open' : ''}${drag.over(section.id)}`} data-section={section.id} {...drag.target(section.id)}>
      <div className="cz-row-head" draggable onDragStart={(event) => drag.start(event, section.id)} onDragEnd={drag.end}>
        <button type="button" className="side-grip" aria-label={`Move ${name}`} title="Drag, or use the arrow keys" onKeyDown={press}>
          <Icon name="drag" size={14} />
        </button>
        <button type="button" className="cz-name" aria-expanded={open} onClick={() => pickSection(open ? undefined : section.id)}>
          {name}
        </button>
        {own && <IconButton icon="trash" size="sm" label={`Take ${name} off this page`} onClick={() => page.edit((now) => removeSection(now, phone, section.id))} />}
        <IconButton icon={section.visible ? 'eye' : 'eyeOff'} size="sm" label={`${section.visible ? 'Hide' : 'Show'} ${name}`} onClick={() => page.edit((now) => toggleSection(now, phone, section.id))} />
      </div>
      {open && (
        <div className="cz-options">
          {styles.length > 1 ? (
            <>
              <StyleChoice label={`${name}, show as`} value={section.style} choices={styles} onChange={(style) => page.edit((now) => styleSection(now, phone, section.id, style))} />
              <div className="option-row">
                <span>Size</span>
                <SizeChoice label={`${name}, size`} value={section.size} onChange={(size) => page.edit((now) => sizeSection(now, phone, section.id, size))} />
              </div>
            </>
          ) : (
            <p className="muted small">This one always looks the same. You can move or hide it.</p>
          )}
        </div>
      )}
    </li>
  )
}

/** Dragging one row over another; a drag that started elsewhere is ignored. */
function useDrag(page: PageHandle) {
  const [from, setFrom] = useState<string>()
  const [at, setAt] = useState<{id: string; after: boolean}>()
  const end = () => {
    setFrom(undefined)
    setAt(undefined)
  }
  const half = (event: DragEvent<HTMLElement>) => dropsAfter(event.clientY, event.currentTarget.getBoundingClientRect())
  return {
    start: (event: DragEvent, id: string) => {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('application/x-keepfin-section', id)
      setFrom(id)
    },
    end,
    over: (id: string) => (from && from !== id && at?.id === id ? (at.after ? ' drop-after' : ' drop-before') : ''),
    target: (id: string) => ({
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!from) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const after = half(event)
        if (at?.id !== id || at.after !== after) setAt({id, after})
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!from) return
        event.preventDefault()
        const after = half(event)
        page.edit((now) => moveSection(now, page.phone, from, id, after))
        end()
      },
    }),
  }
}

function AddSection({page}: {page: PageHandle}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const own = useOwnChoices()
  const there = new Set(page.state.sections.map((section) => section.id))
  const found = own.filter((entry) => !there.has(entry.id) && entry.name.toLowerCase().includes(query.trim().toLowerCase()))
  if (!open)
    return (
      <Button icon="plus" onClick={() => setOpen(true)}>
        Add a section
      </Button>
    )
  return (
    <section className="cz-add" aria-label="Add a section">
      <div className="cz-add-head">
        <strong>Add a section</strong>
        <IconButton icon="close" size="sm" label="Close the list" onClick={() => setOpen(false)} />
      </div>
      {own.length > 8 && <input className="input" type="search" aria-label="Find a playlist or space" placeholder="Find a playlist or space" value={query} onChange={(event) => setQuery(event.target.value)} />}
      <ul className="cz-add-list">
        {found.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => {
                page.edit((now) => addSection(now, page.phone, entry.id))
                pickSection(entry.id)
                setOpen(false)
              }}
            >
              <Icon name={entry.icon} size={16} />
              <span className="cz-add-name">{entry.name}</span>
              <span className="muted small">{entry.group}</span>
            </button>
          </li>
        ))}
        {!found.length && <li className="muted small">Nothing left to add.</li>}
      </ul>
    </section>
  )
}

/** Ctrl+Z and Ctrl+Shift+Z (Ctrl+Y), except while typing. */
function useUndoKeys(page: PageHandle) {
  const latest = useRef(page)
  latest.current = page
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (!isCommandKey(event) || event.altKey || (event.target as HTMLElement).closest('input:not([type=range]), textarea')) return
      const letter = event.key.toLowerCase()
      if (letter === 'z' && !event.shiftKey) latest.current.undo()
      else if (letter === 'y' || letter === 'z') latest.current.redo()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}

function Panel({now}: {now: Customizing}) {
  const page = usePage(now.page, now.phone)
  const drag = useDrag(page)
  const nameOf = useSectionName(now.page)
  useUndoKeys(page)
  return (
    <aside className="side-panel cz-panel" aria-label={`Customize ${now.name}`}>
      <header className="np-head">
        <strong>Customize {now.name}</strong>
        <span className="cz-tools">
          <IconButton icon="undo" size="sm" label="Undo" title={`Undo (${shortcut('Z')})`} disabled={!page.canUndo} onClick={page.undo} />
          <IconButton icon="redo" size="sm" label="Redo" title={`Redo (${shortcut('Z', {shift: true})})`} disabled={!page.canRedo} onClick={page.redo} />
        </span>
      </header>
      <ul className="cz-list" aria-label={`Sections of ${now.name}`}>
        {page.state.sections.map((section) => {
          const name = nameOf(section.id)
          return name && <Row key={section.id} page={page} section={section} name={name} open={now.section === section.id} drag={drag} />
        })}
      </ul>
      {(now.page === 'home' || now.page === 'library') && <AddSection page={page} />}
      <section className="cz-cards" aria-label="Cards on every page">
        <h3>Cards on every page</h3>
        <CardSizeSlider />
        <CardTextChoice />
      </section>
      <footer className="cz-foot">
        <Button variant="ghost" disabled={page.isDefault} onClick={page.reset}>
          Reset {now.name}
        </Button>
        <Button variant="primary" icon="lock" onClick={stopCustomizing}>
          Done
        </Button>
      </footer>
    </aside>
  )
}

export function CustomizePanel() {
  const now = useCustomizing()
  return now ? <Panel key={now.page} now={now} /> : null
}
