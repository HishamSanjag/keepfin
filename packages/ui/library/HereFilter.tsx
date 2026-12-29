// The "On this PC" filter of a space (the phone's "On this phone"): offered only while a server is connected, since only then a list holds files that live elsewhere.
import {words} from '../platformWords'
import {useMemo, useState} from 'react'
import {notOnThisPc, type LibraryItem} from '../../shared/library'
import {useServerLink} from '../serverLink'
import {Button, EmptyState} from '../ui/controls'

export function useHereFilter(items: LibraryItem[], allowed: boolean) {
  const [chosen, setOn] = useState(false)
  const offered = !!useServerLink().state?.connection && allowed
  // leaving the server hides the chip, so it must stop filtering too
  const on = chosen && offered
  const shown = useMemo(() => (on ? items.filter((item) => !notOnThisPc(item)) : items), [items, on])
  return {offered, on, setOn, shown}
}

export function HereChip({filter}: {filter: ReturnType<typeof useHereFilter>}) {
  if (!filter.offered) return null
  return (
    <div className="chips" role="group" aria-label="Filter by place">
      <button type="button" className={`chip chip-lg${filter.on ? ' on' : ''}`} aria-pressed={filter.on} onClick={() => filter.setOn(!filter.on)}>
        On {words.thisPc}
      </button>
    </div>
  )
}

export function NothingHere({onClear}: {onClear: () => void}) {
  return (
    <EmptyState icon="search" title={`Nothing on ${words.thisPc}`} actions={<Button size="sm" onClick={onClear}>Show everything</Button>}>
      These files are on your other places. Turn the filter off to see them.
    </EmptyState>
  )
}
