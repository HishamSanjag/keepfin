// The rows of every list: songs, videos and files, and things that open (albums, artists, playlists, folders). A row is one button from edge
// to edge with its words over it, so links and the heart inside it stay buttons of their own. With `columns` it is a line of a table whose
// column widths come from the list (`tableColumns`); with `line` it is one line of words without a picture.
import {memo, useContext, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode} from 'react'
import type {ColumnId, SortKey} from '../../shared/core/pages'
import {songWords, type LibraryItem} from '../../shared/library'
import {formatBytes, formatDuration, relativeTime} from '../format'
import {isCommandKey} from '../platformWords'
import {request, serverMode} from '../bridge'
import {navigate} from '../nav'
import {qualityChip} from '../player/panels'
import {usePlayer} from '../player/playerStore'
import {isUnavailable} from '../sharedspaces/registry'
import {IconButton} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {Menu} from '../ui/Menu'
import {Art, Mosaic, ProgressTick} from './Art'
import {CollectionContext} from './collectionContext'
import {itemMenu} from './itemMenu'
import {setLibView} from './libNav'
import {isVideoSong, toggleFavorite, useLibItem} from './libStore'
import {norm} from './model'
import {awayLine, soloLine, useItemPlace} from './placeState'
import type {CellState} from './VirtualCollection'
import type {TileSelect} from './controller'

export function dragOut(event: DragEvent, ids: string[]) {
  // Native drag to Explorer is started by the main process (webContents.startDrag) with a real file path.
  event.preventDefault()
  if (serverMode) return // no folder on the server to drag files out to
  void request({op: 'libraryDrag', id: ids[0], ids} as never).catch(() => {})
}

export function Heart({id, favorite, title}: {id: string; favorite?: boolean; title: string}) {
  return (
    <IconButton
      icon={favorite ? 'heartFill' : 'heart'}
      size="sm"
      tabIndex={-1}
      className={`heart${favorite ? ' on' : ''}`}
      label={favorite ? `Remove ${title} from favorites` : `Add ${title} to favorites`}
      aria-pressed={!!favorite}
      onClick={() => void toggleFavorite(id)}
    />
  )
}

export const CheckBox = ({on, className = ''}: {on: boolean; className?: string}) => (
  <span className={`check-box${className ? ` ${className}` : ''}${on ? ' on' : ''}`} aria-hidden="true">
    {on && <Icon name="check" size={13} />}
  </span>
)

function PlayState({id, index, number}: {id: string; index: number; number?: number | string}) {
  const state = usePlayer((s) => (s.currentId === id ? (s.playing ? 2 : 1) : 0))
  return (
    <span className={`row-lead${state ? ' is-current' : ''}`} aria-hidden="true">
      {state === 2 ? (
        <span className="eq">
          <i />
          <i />
          <i />
        </span>
      ) : (
        <span className="row-index tabular">{state === 1 ? <Icon name="pause" size={14} /> : (number ?? index + 1)}</span>
      )}
      <Icon name="play" size={15} className="row-play" />
    </span>
  )
}

// ---- columns -------------------------------------------------------------------------------------------------------

const openArtist = (name: string) => (setLibView({type: 'artist', key: norm(name)}), navigate('Library'))
const openAlbum = (item: LibraryItem) => (setLibView({type: 'album', key: `${norm(item.album)}|${norm(item.albumArtist)}`}), navigate('Library'))
const sources: Record<string, string> = {youtube: 'YouTube', spotify: 'Spotify', 'apple-music': 'Apple Music', deezer: 'Deezer'}

const Link = ({children, onOpen}: {children: string; onOpen: () => void}) => (
  <button type="button" className="row-link" tabIndex={-1} title={children} onClick={onOpen}>
    {children}
  </button>
)

function value(column: ColumnId, item: LibraryItem): ReactNode {
  switch (column) {
    case 'artist': {
      const name = item.artist || item.albumArtist
      return name && <Link onOpen={() => openArtist(name)}>{name}</Link>
    }
    case 'album':
      return item.album && <Link onOpen={() => openAlbum(item)}>{item.album}</Link>
    case 'channel':
      return item.artist
    case 'added':
      return relativeTime(item.addedAt).replace(/^(Today|Yesterday) .*$/, '$1')
    case 'plays':
      return item.plays ? item.plays.toLocaleString() : ''
    case 'quality':
      return item.kind === 'video' && item.height ? `${item.height}p` : qualityChip(item.path)
    case 'year':
      return item.year
    case 'genre':
      return item.genre
    case 'source':
      return sources[item.sourceId?.split(':')[0] ?? '']
    case 'size':
      return formatBytes(item.size)
    case 'length':
      return formatDuration(item.duration)
  }
}

const spoken: Partial<Record<ColumnId, string>> = {album: 'Album', added: 'Added', plays: 'Plays', year: 'Year', genre: 'Genre', source: 'From', size: 'Size'}

/** Each value says what it is to a screen reader, which hears a list and not a table. */
const Cells = ({columns, item}: {columns: readonly ColumnId[]; item: LibraryItem}) =>
  columns.map((column) => {
    const shown = value(column, item)
    return (
      <span key={column} className={`row-col tabular col-${column}`}>
        {shown && spoken[column] && <span className="sr-only">{spoken[column]} </span>}
        {shown}
      </span>
    )
  })

const number = new Set<ColumnId>(['plays', 'size', 'length'])
export const isNumberColumn = (column: ColumnId) => number.has(column)

/** The grid of a table: the number, the title, the columns (the length always last) and the row's own buttons before it. */
export function tableColumns(columns: readonly {id: ColumnId; least: number; share: number}[], lead: boolean): string {
  const track = ({least, share}: {least: number; share: number}) => (share ? `minmax(${least}px, ${share}fr)` : `${least}px`)
  const length = columns.find((column) => column.id === 'length')
  return [lead ? '36px' : '', 'minmax(0, 3.4fr)', ...columns.filter((column) => column !== length).map(track), '64px', length ? track(length) : ''].filter(Boolean).join(' ')
}

const sortOf: Partial<Record<ColumnId, SortKey>> = {artist: 'artist', album: 'album', added: 'added', plays: 'plays', year: 'year', size: 'size', length: 'duration'}

/** The names over the columns; one that the list can be sorted by is a button. */
export function TableHead({
  columns,
  lead,
  sorts,
  sort,
  reverse,
  onSort,
}: {
  columns: readonly {id: ColumnId; label: string}[]
  lead: boolean
  sorts: readonly SortKey[]
  sort: SortKey
  reverse: boolean
  onSort: (change: {sort: SortKey; reverse: boolean}) => void
}) {
  const name = (label: string, key: SortKey | undefined, className: string) => {
    if (!key || !sorts.includes(key)) return <span key={label} className={className}>{label}</span>
    const on = sort === key
    return (
      <span key={label} className={className}>
        <button type="button" className={on ? 'on' : undefined} aria-label={`Sort by ${label.toLowerCase()}${on ? (reverse ? ', reversed' : ', on') : ''}`} onClick={() => onSort({sort: key, reverse: on ? !reverse : false})}>
          {label}
          {on && <Icon name={reverse ? 'chevronUp' : 'chevronDown'} size={13} />}
        </button>
      </span>
    )
  }
  const length = columns.find((column) => column.id === 'length')
  return (
    <div className="table-head">
      {lead && <span className="col-lead">#</span>}
      {name('Title', 'title', 'col-title')}
      {columns.filter((column) => column !== length).map((column) => name(column.label, sortOf[column.id], `col-${column.id}`))}
      <span aria-hidden="true" />
      {length && name(length.label, 'duration', 'col-length')}
    </div>
  )
}

// ---- rows ----------------------------------------------------------------------------------------------------------

type ItemRowProps = {id: string; state: CellState; number?: number | string; lead?: boolean; line?: boolean; columns?: readonly ColumnId[]; /** Without a picture: every song of an album has the same one. */ plain?: boolean}

function ItemRow({id, state, number, lead = true, line, columns, plain, wide}: ItemRowProps & {wide?: boolean}) {
  const item = useLibItem(id)
  const place = useItemPlace(item)
  const away = awayLine(place)
  const api = useContext(CollectionContext)!
  const playing = usePlayer((s) => s.currentId === id)
  const kind = wide ? 'file-row' : 'song-row'
  if (!item) return <div className={`row ${kind} is-gone`} />
  const selected = api.selected.has(id)
  const artist = item.artist || item.albumArtist
  const gone = api.removed?.has(id) ? (isUnavailable(id) ? 'Needs the server' : 'Removed from the playlist · kept here') : undefined
  const note = item.missing ? (away ?? 'File missing') : (gone ?? soloLine(place))
  // a column that says it already leaves the second line to the rest
  const facts = [!columns?.some((column) => column === 'artist' || column === 'channel') && artist, wide && !columns && item.kind === 'video' && item.height ? `${item.height}p` : ''].filter(Boolean).join(' · ')
  const favorite = item.kind === 'video' || item.kind === 'audio'
  const shown = columns?.filter((column) => column !== 'length')
  const hasLength = columns ? columns.includes('length') : true
  return (
    <div
      className={`row ${kind}${line ? ' is-line' : ''}${selected ? ' is-selected' : ''}${playing ? ' is-current' : ''}${item.missing && !away ? ' is-missing' : ''}${gone ? ' is-removed' : ''}`}
      data-lead={lead || undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        api.menuAt(id, {x: event.clientX, y: event.clientY})
      }}
    >
      <button
        type="button"
        className="row-main"
        data-focus
        tabIndex={state.tabIndex}
        aria-label={`${item.title}${artist && !wide ? `, ${artist}` : ''}`}
        aria-pressed={api.selecting ? selected : undefined}
        draggable
        onDragStart={(event) => dragOut(event, api.dragIds(id))}
        onClick={(event: MouseEvent) => api.activate(id, state.index, event)}
      />
      {api.selecting ? <CheckBox on={selected} /> : lead ? <PlayState id={id} index={state.index} number={number} /> : null}
      <span className="row-what">
        {!line &&
          !plain &&
          (wide ? (
            <span className="file-thumb">
              <Art id={item.id} hasArt={item.hasArt} kind={item.kind} label={item.title} />
              <ProgressTick item={item} />
            </span>
          ) : (
            <Art id={item.id} hasArt={item.hasArt} kind={item.kind} label={item.title} className="row-art" size={18} />
          ))}
        <span className="row-text">
          <span className="row-title" title={item.title}>
            {item.title}
          </span>
          {(facts || note || isVideoSong(item)) && (
            <span className="row-sub">
              {/* a music video kept as a song: it plays as its sound, Watch video shows the picture */}
              {isVideoSong(item) && <span className="row-tag">{songWords.videoTag}</span>}
              {note ?? facts}
            </span>
          )}
        </span>
      </span>
      {shown && <Cells columns={shown} item={item} />}
      <span className="row-actions">
        {favorite && <Heart id={id} favorite={item.favorite} title={item.title} />}
        <Menu label={`More actions for ${item.title}`} items={itemMenu([item])} tabbable={false} />
      </span>
      {hasLength && <span className="row-col row-time tabular col-length">{formatDuration(item.duration)}</span>}
    </div>
  )
}

/** One song: its number or the moving bars, cover, title and artist, the columns, heart, menu and length. */
export const SongRow = memo((props: ItemRowProps) => <ItemRow {...props} />)
/** A video or any file: a wide picture instead of a cover. */
export const FileRow = memo((props: ItemRowProps) => <ItemRow lead={false} {...props} wide />)

/** An album, artist, playlist or folder as a row. */
export const OpenRow = memo(function OpenRow({
  state,
  title,
  sub,
  art,
  round,
  onOpen,
  icon,
  menu,
  select,
  follow,
  note,
  line,
  detail,
  label,
}: {
  state: CellState
  title: string
  sub?: string
  art?: string[]
  /** An artist's picture. */
  round?: boolean
  onOpen: () => void
  icon?: string
  menu?: () => ReactNode
  select?: TileSelect
  /** A Follow toggle that always shows. */
  follow?: ReactNode
  /** A calm note after the facts (a failed check). */
  note?: ReactNode
  line?: boolean
  /** The number at the end ("12 songs"). */
  detail?: string
  label?: string
}) {
  return (
    <div className={`row song-row open-row${line ? ' is-line' : ''}${select?.selected ? ' is-selected' : ''}`}>
      <button
        type="button"
        className="row-main"
        data-focus
        tabIndex={state.tabIndex}
        aria-label={label || `${title}${sub ? `, ${sub}` : ''}`}
        aria-pressed={select?.selecting ? select.selected : undefined}
        onClick={(event) => (select && (select.selecting || isCommandKey(event)) ? select.toggle() : onOpen())}
      />
      {select?.selecting && <CheckBox on={select.selected} />}
      <span className="row-what">
        {!line && <span className={`art row-art${round ? ' round' : ''}`}>{art && art.length ? <Mosaic ids={art} kind="audio" /> : <Icon name={icon || 'disc'} size={18} />}</span>}
        <span className="row-text">
          <span className="row-title" title={title}>
            {title}
          </span>
          {(sub || note) && (
            <span className="row-sub">
              {sub}
              {note && <span className="row-note">{note}</span>}
            </span>
          )}
        </span>
      </span>
      {follow && <span className="row-follow">{follow}</span>}
      {menu && <span className="row-actions">{menu()}</span>}
      {detail && <span className="row-col tabular row-detail">{detail}</span>}
    </div>
  )
})

/** The CSS variable a list sets so all its rows share the same columns. */
export const tableStyle = (columns: string) => ({'--cols': columns}) as CSSProperties
