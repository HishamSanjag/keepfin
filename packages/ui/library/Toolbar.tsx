import {shortcut} from '../platformWords'
import {useState, type ReactNode} from 'react'
import {plural} from '../format'
import {PageToolbar} from '../shell/PageToolbar'
import {usePhone} from '../shell/phone'
import {PhoneBarActions} from '../shell/phoneBar'
import {PhoneSheet} from '../shell/PhoneShell'
import {Button} from '../ui/controls'
import type {PageHandle} from '../media/pageStore'
import {ViewMenu, ViewOptions} from '../media/ViewMenu'
import {Icon} from '../ui/Icon'
import {openDialog} from './dialogState'
import {mayAll} from './reach'
import type {Selection} from './controller'
import {isDeviceItem} from './deviceMenu'
import {getLibItem, useLibrary} from './libStore'
import {playAll} from '../player/play'
import type {LibraryItem} from '../../shared/library'
import {playableKind} from './model'

export function SearchBox({value, onChange, placeholder, label, busy, autoFocus}: {value: string; onChange: (value: string) => void; placeholder: string; label: string; busy?: boolean; autoFocus?: boolean}) {
  return (
    <div className="search lib-search">
      <Icon name="search" size={15} />
      <input
        className="input"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation()
            onChange('')
          }
        }}
      />
      {busy && <span className="search-busy" aria-hidden="true" />}
    </div>
  )
}

/** The toolbar row of a list: tabs or kinds on the left; the filter, View, Select and Add on the right. */
export function Toolbar({
  left,
  search,
  page,
  name,
  selection,
  addTo,
}: {
  left?: ReactNode
  search?: {value: string; onChange: (value: string) => void; placeholder: string; busy?: boolean}
  /** How the list shows; without it there is nothing to choose. */
  page?: PageHandle
  name: string
  selection?: {selecting: boolean; setSelecting: (on: boolean) => void}
  /** Space id that Add files imports into. */
  addTo?: string
}) {
  const phone = usePhone()
  const [filtering, setFiltering] = useState(false)
  const [sheet, setSheet] = useState(false)
  if (phone) {
    const showSearch = !!search && (filtering || !!search.value)
    return (
      <>
        <PhoneBarActions>
          {search && (
            <button type="button" className="icon-btn phone-bar-btn" aria-label="Search and filter" aria-pressed={showSearch} onClick={() => setFiltering(!showSearch)}>
              <Icon name="search" size={22} />
            </button>
          )}
          <button type="button" className="icon-btn phone-bar-btn" aria-label="Sort, view and more" aria-haspopup="dialog" onClick={() => setSheet(true)}>
            <Icon name="more" size={22} />
          </button>
        </PhoneBarActions>
        <PageToolbar
          label="Library toolbar"
          left={left}
          right={showSearch ? <SearchBox autoFocus={!search.value} value={search.value} onChange={search.onChange} placeholder={search.placeholder} label={search.placeholder} busy={search.busy} /> : undefined}
        />
        <PhoneSheet open={sheet} onClose={() => setSheet(false)} label="Sort, view and more">
          {page && (
            <div className="phone-sheet-body view-options">
              <ViewOptions page={page} />
            </div>
          )}
          {selection && (
            <button type="button" className="phone-sheet-row" onClick={() => (setSheet(false), selection.setSelecting(!selection.selecting))}>
              <Icon name="check" size={20} />
              <span>{selection.selecting ? 'Done selecting' : 'Select'}</span>
            </button>
          )}
          {addTo && (
            <button type="button" className="phone-sheet-row" onClick={() => (setSheet(false), openDialog({type: 'addFrom', space: addTo}))}>
              <Icon name="plus" size={20} />
              <span>Add files</span>
            </button>
          )}
        </PhoneSheet>
      </>
    )
  }
  return (
    <PageToolbar
      label="Library toolbar"
      left={left}
      right={
        <>
          {search && <SearchBox value={search.value} onChange={search.onChange} placeholder={search.placeholder} label={search.placeholder} busy={search.busy} />}
          {page && <ViewMenu page={page} name={name} />}
          {selection && (
            <Button size="sm" variant="secondary" icon="check" aria-pressed={selection.selecting} onClick={() => selection.setSelecting(!selection.selecting)}>
              {selection.selecting ? 'Done' : 'Select'}
            </Button>
          )}
          {addTo && (
            <Button size="sm" variant="secondary" icon="plus" onClick={() => openDialog({type: 'addFrom', space: addTo})}>
              Add
            </Button>
          )}
        </>
      }
    />
  )
}
/** What a selection of tiles (albums, artists, folders...) looks like to the bar. */
export type TileBar = {
  noun: string
  count: number
  total: number
  /** Items the actions apply to. */
  ids: string[]
  selectAll: () => void
  clear: () => void
  /** Hide actions that destroy files (a playlist is a list of songs, not a folder to wipe). */
  safe?: boolean
}

/** Shown while selecting: what is selected, Select all / Select none, and what the selection can do. */
export function SelectionBar({selection, total, onRemoveFromPlaylist, tiles}: {selection: Selection; total: number; onRemoveFromPlaylist?: (ids: string[]) => void; tiles?: TileBar}) {
  // A long file operation (delete, move, import) owns the files: the actions wait until it ends.
  const working = !!useLibrary().snapshot.operation
  if (!selection.selecting) return null
  const ids = tiles ? tiles.ids : [...selection.selected]
  const count = tiles ? tiles.count : ids.length
  const units = tiles ? tiles.total : total
  const noun = tiles ? tiles.noun : 'item'
  const items = ids.map(getLibItem).filter((item): item is LibraryItem => !!item)
  // moving and deleting take the right to manage the space they are in
  const mayDelete = mayAll(items, 'manage')
  const mayMove = mayDelete
  const songs = items.filter(playableKind)
  const none = ids.length === 0 || working
  // songs of Music on this PC stay where they are
  const onDevice = items.some(isDeviceItem)
  const all = units > 0 && count === units
  const toggleAll = () => (all ? (tiles ? tiles.clear() : selection.clear()) : tiles ? tiles.selectAll() : selection.selectAll())
  return (
    <div className="selection-bar" role="region" aria-label="Selection">
      <span className="selection-count tabular" role="status">
        {count === 0
          ? 'Choose items to act on them'
          : `${count.toLocaleString()} selected${tiles && ids.length !== count ? ` · ${plural(ids.length, 'item')}` : ''}`}
      </span>
      <Button size="sm" variant="secondary" className="select-all-btn" disabled={units === 0} title={all ? 'Select none' : `Select all ${plural(units, noun)} (${shortcut('A')})`} onClick={toggleAll}>
        {all ? 'Select none' : 'Select all'}
      </Button>
      <span className="selection-actions">
        <Button size="sm" icon="play" disabled={none} onClick={() => playAll(items)}>
          Play
        </Button>
        <Button size="sm" icon="playlistAdd" disabled={!songs.length || working} onClick={() => openDialog({type: 'playlistAdd', ids: songs.map((item) => item.id)})}>
          Add to playlist
        </Button>
        <Button size="sm" icon="tag" disabled={!items.length || working || onDevice} onClick={() => openDialog({type: 'tags', ids: items.map((item) => item.id)})}>
          Tags…
        </Button>
        {!tiles?.safe && mayMove && (
          <Button size="sm" icon="move" disabled={none || onDevice} onClick={() => openDialog({type: 'move', ids})}>
            Move to…
          </Button>
        )}
        {onRemoveFromPlaylist && (
          <Button size="sm" icon="close" disabled={none} onClick={() => onRemoveFromPlaylist(ids)}>
            Remove from playlist
          </Button>
        )}
        {!tiles?.safe && mayDelete && (
          <Button size="sm" variant="danger" icon="trash" disabled={none} onClick={() => openDialog({type: 'deleteFiles', ids})}>
            Delete file…
          </Button>
        )}
      </span>
    </div>
  )
}
