import {isCommandKey} from '../platformWords'
import {memo, type CSSProperties, type ReactNode} from 'react'
import type {CardKind} from '../../shared/core/layout'
import {timeLeft} from '../../shared/core/playback'
import {formatDuration, relativeTime} from '../format'
import {usePlayer} from '../player/playerStore'
import {IconButton} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {Menu} from '../ui/Menu'
import {Art, Mosaic, ProgressTick} from './Art'
import {itemMenu} from './itemMenu'
import {awayLine, soloLine, useItemPlace} from './placeState'
import {useLibItem} from './libStore'
import type {LibraryItem} from '../../shared/library'
import type {Album, Artist, FolderCard as FolderModel} from './model'
import type {CellState} from './VirtualCollection'
import type {TileSelect} from './controller'
import {removedLine, useCollectionApi} from './collectionContext'
import {CheckBox, dragOut, Heart} from './rows'

export {CollectionContext, useCollectionApi, type CollectionApi} from './collectionContext'
export {FileRow, OpenRow, SongRow} from './rows'

/** The cell state of a card in a section: the first card is the section's tab stop. */
export const sectionCell = (index: number): CellState => ({index, focused: false, tabIndex: index === 0 ? 0 : -1})

const kindWord: Record<LibraryItem['kind'], string> = {video: 'Video', audio: 'Song', image: 'Photo', other: 'File'}

/** "4 min left", or "0:11 left" under a minute, from a resume position. */
const timeLeftLabel = (item: LibraryItem) => (item.duration && item.position !== undefined ? timeLeft(Math.max(0, item.duration - item.position)) : '')

/** The art box of a card: 16:9, a square, or a photo's own shape at the page's photo height. */
const artShape = (kind: CardKind) => (kind === 'video' ? '' : kind === 'photo' ? ' photo' : kind === 'round' ? ' square round' : ' square')

/** A poster, cover, photo or tile of one library item. `kind` is its card shape; a video is 16:9 and anything else a square unless said. */
export const ItemCard = memo(function ItemCard({id, state, kind, resume}: {id: string; state: CellState; kind?: CardKind; resume?: {onRemove: () => void}}) {
  const item = useLibItem(id)
  const place = useItemPlace(item)
  const away = awayLine(place)
  const api = useCollectionApi()
  const playing = usePlayer((s) => s.currentId === id)
  if (!item) return <div className="card is-gone" />
  const selected = api.selected.has(id)
  const shape = kind ?? (item.kind === 'video' ? 'video' : 'square')
  const details = [item.artist, item.kind === 'video' && shape === 'video' ? relativeTime(item.addedAt).replace(/^(Today|Yesterday) .*$/, '$1') : item.kind === 'image' && item.width ? `${item.width}×${item.height}` : item.album].filter(Boolean).join(' · ')
  const gone = removedLine(api, id)
  const sub = item.missing ? away ?? 'File missing' : gone ? gone : soloLine(place) ?? resume ? timeLeftLabel(item) : details || (shape === 'tile' ? kindWord[item.kind] : '')
  return (
    <div
      className={`card${selected ? ' is-selected' : ''}${playing ? ' is-current' : ''}${(item.missing && !away) || gone ? ' is-out' : ''}`}
      data-kind={shape}
      style={shape === 'photo' && item.width && item.height ? ({'--ratio': item.width / item.height} as CSSProperties) : undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        api.menuAt(id, {x: event.clientX, y: event.clientY})
      }}
    >
      <button
        type="button"
        className="card-main"
        data-focus
        tabIndex={state.tabIndex}
        aria-label={resume || gone ? `${item.title}, ${sub}` : item.title}
        aria-pressed={api.selecting ? selected : undefined}
        draggable
        onDragStart={(event) => dragOut(event, api.dragIds(id))}
        onClick={(event) => api.activate(id, state.index, event)}
      >
        <span className={`card-art${artShape(shape)}`}>
          <Art id={item.id} hasArt={item.hasArt} kind={item.kind} label={item.title} size={30} space={item.space} />
          {item.kind === 'video' && item.duration && !resume ? <span className="card-time tabular">{formatDuration(item.duration)}</span> : null}
          <ProgressTick item={item} />
          {api.selecting ? (
            <CheckBox on={selected} className="card-check" />
          ) : (
            <span className="card-play" aria-hidden="true">
              <Icon name={playing ? 'pause' : 'play'} size={18} />
            </span>
          )}
        </span>
        <span className="card-words">
          <span className="card-title" title={item.title}>
            {item.title}
          </span>
          <span className="card-sub">{sub}</span>
        </span>
      </button>
      <span className="card-actions">
        {resume && <IconButton icon="close" size="sm" label={`Remove ${item.title} from Continue watching`} onClick={resume.onRemove} />}
        {(item.kind === 'video' || item.kind === 'audio') && <Heart id={id} favorite={item.favorite} title={item.title} />}
        <Menu label={`More actions for ${item.title}`} items={itemMenu([item])} tabbable={false} />
      </span>
    </div>
  )
})

/** A tile that opens something (album, artist, folder, playlist). */
export const OpenCard = memo(function OpenCard({
  state,
  title,
  sub,
  art,
  kind = 'square',
  onOpen,
  menu,
  onContextMenu,
  label,
  badge,
  tag,
  play,
  icon,
  select,
  follow,
  note,
}: {
  state: CellState
  title: string
  sub?: string
  art?: string[]
  kind?: Extract<CardKind, 'square' | 'round' | 'mix' | 'tile' | 'video'>
  onOpen: () => void
  menu?: () => ReactNode
  onContextMenu?: (at: {x: number; y: number}) => void
  label?: string
  /** A small tag on the artwork (a length, "MIX"). */
  badge?: string
  /** A word before the sub line ("Music video"). */
  tag?: string
  /** The card plays something rather than opening a page. */
  play?: boolean
  icon?: string
  /** Makes the tile selectable: while selecting a click toggles it, and Ctrl+click starts selecting. */
  select?: TileSelect
  /** A one-tap Follow toggle under the name (always visible). */
  follow?: ReactNode
  /** A calm note that takes the place of the sub line (a failed check). */
  note?: ReactNode
}) {
  return (
    <div
      className={`card${select?.selected ? ' is-selected' : ''}`}
      data-kind={kind}
      onContextMenu={
        onContextMenu &&
        ((event) => {
          event.preventDefault()
          onContextMenu({x: event.clientX, y: event.clientY})
        })
      }
    >
      <button
        type="button"
        className="card-main"
        data-focus
        tabIndex={state.tabIndex}
        aria-label={label || `${title}${sub ? `, ${sub}` : ''}`}
        aria-pressed={select?.selecting ? select.selected : undefined}
        onClick={(event) => (select && (select.selecting || isCommandKey(event)) ? select.toggle() : onOpen())}
      >
        <span className={`card-art${artShape(kind)}`}>
          {art && art.length ? <Mosaic ids={art} kind="audio" /> : <span className="art art-placeholder"><Icon name={icon || 'disc'} size={30} /></span>}
          {badge && <span className="card-time tabular">{badge}</span>}
          {select?.selecting ? (
            <CheckBox on={select.selected} className="card-check" />
          ) : (
            <span className="card-play" aria-hidden="true">
              <Icon name={play ? 'play' : 'chevron'} size={18} />
            </span>
          )}
        </span>
        <span className="card-words">
          <span className="card-title" title={title}>
            {title}
          </span>
          <span className="card-sub">
            {tag && <span className="row-tag">{tag}</span>}
            {note ? <span className="row-note">{note}</span> : sub}
          </span>
        </span>
      </button>
      {menu && <span className="card-actions">{menu()}</span>}
      {follow && <div className="card-follow">{follow}</div>}
    </div>
  )
})

export const albumSub = (album: Album) => [album.artist, album.year].filter(Boolean).join(' · ')
export const artistSub = (artist: Artist) => `${artist.albums.length ? `${artist.albums.length} ${artist.albums.length === 1 ? 'album' : 'albums'} · ` : ''}${artist.songs.length} ${artist.songs.length === 1 ? 'song' : 'songs'}`
export const folderSub = (folder: FolderModel) => `${folder.count} ${folder.count === 1 ? 'item' : 'items'}`
