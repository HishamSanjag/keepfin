// The places of the library: Music (songs, albums, artists), Videos, Photos and Playlists. Each shows everything of its kind from every
// space, with the same head, filter and View menu. Opening something goes to its own page.
import {useMemo, useState, type ReactNode} from 'react'
import type {LibraryItem} from '../../shared/library'
import {ItemSection} from '../media/ItemSection'
import {usePage} from '../media/pageStore'
import {useCardSizes} from '../media/useCardSizes'
import {plural, formatBytes} from '../format'
import {playAll} from '../player/play'
import {addToQueue} from '../player/playerStore'
import {useCan} from '../server'
import {PageHeader} from '../shell/PageHeader'
import {usePhone} from '../shell/phone'
import {Button, EmptyState, Tabs} from '../ui/controls'
import {Menu, type MenuItem} from '../ui/Menu'
import {openDialog} from './dialogState'
import {NoMatches, PasteLinkButton} from './Empty'
import {ItemList} from './ItemList'
import {setLibFilter, setLibView, type LibFilter} from './libNav'
import {isSong, useLibrary, useLibrarySettings} from './libStore'
import {continueWatching, durationWords, groupAlbums, groupArtists, inProgress, matchesQuery, norm, queryWords, totalDuration} from './model'
import {AlbumsGrid, ArtistsGrid, PlaylistTiles, type PlaylistTarget, type TileKindFilter} from './MusicViews'
import {Skeleton} from './Skeleton'
import {Toolbar} from './Toolbar'

export type Kind = 'songs' | 'albums' | 'artists' | 'videos' | 'photos' | 'playlists' | 'collections'
const EMPTY: LibraryItem[] = []

const openTarget = (target: PlaylistTarget) => {
  if (target.type === 'playlist' || target.type === 'collection') setLibView({type: target.type, id: target.id})
  else if (target.type === 'smart') setLibView({type: 'smart', id: target.id})
}
const matching = (items: LibraryItem[], query: string) => {
  const words = queryWords(query)
  return words.length ? items.filter((item) => matchesQuery(item, words)) : items
}

function Chips<T extends string>({label, value, options, onChange}: {label: string; value: T; options: readonly {id: T; label: string}[]; onChange: (value: T) => void}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" className={`chip${value === option.id ? ' on' : ''}`} aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** "Music space…", "Add files": what belongs to the space new things of this kind land in. */
function useSpaceActions(route: 'music' | 'video' | undefined): MenuItem[] {
  const settings = useLibrarySettings()
  const mayAdd = useCan('upload')
  const id = route && settings?.routes[route]
  const space = settings?.spaces.find((entry) => entry.id === id)
  if (!space) return []
  return [
    ...(mayAdd ? [{label: `Add files to ${space.name}…`, icon: 'plus', onSelect: () => openDialog({type: 'addFrom', space: space.id})}] : []),
    {label: `Open the ${space.name} space`, icon: 'folderOpen', onSelect: () => setLibView({type: 'space', id: space.id})},
  ]
}

function Head({title, caption, items, more}: {title: string; caption: string; items: LibraryItem[]; more: MenuItem[]}) {
  const menu: MenuItem[] = [...(items.length ? [{label: 'Add to queue', icon: 'queue', onSelect: () => addToQueue(items.map((item) => item.id))}] : []), ...more]
  return (
    <PageHeader
      title={title}
      caption={caption}
      actions={
        <>
          {items.length > 0 && (
            <>
              <Button variant="primary" icon="play" aria-label="Play all" onClick={() => playAll(items)}>
                Play
              </Button>
              <Button icon="shuffle" onClick={() => playAll(items, true)}>
                Shuffle
              </Button>
            </>
          )}
          {menu.length > 0 && <Menu label={`More actions for ${title}`} items={menu} />}
        </>
      }
    />
  )
}

const Nothing = ({icon, title, children}: {icon: string; title: string; children: ReactNode}) => (
  <EmptyState icon={icon} title={title} actions={<PasteLinkButton />}>
    {children}
  </EmptyState>
)

// ---- Music ---------------------------------------------------------------------------------------------------------

type MusicTab = 'songs' | 'albums' | 'artists'

function MusicPlace({tab}: {tab: MusicTab}) {
  const lib = useLibrary()
  const phone = usePhone()
  const page = usePage(tab, phone)
  const [query, setQuery] = useState('')
  const [selecting, setSelecting] = useState(false)
  const songs = useMemo(() => lib.snapshot.items.filter(isSong), [lib.snapshot.items])
  const albums = useMemo(() => groupAlbums(songs), [songs])
  const artists = useMemo(() => groupArtists(songs, albums), [songs, albums])
  const q = norm(query)
  const shown = useMemo(() => (tab === 'songs' ? matching(songs, query) : EMPTY), [tab, songs, query])
  const shownAlbums = useMemo(() => (q ? albums.filter((album) => norm(`${album.title} ${album.artist}`).includes(q)) : albums), [albums, q])
  const shownArtists = useMemo(() => (q ? artists.filter((artist) => norm(artist.name).includes(q)) : artists), [artists, q])
  const select = {selecting, onSelectingChange: setSelecting}
  const more = useSpaceActions('music')
  const body = !songs.length ? (
    <Nothing icon="music" title="No music yet">
      Save a song, an album or a playlist and it is sorted here by its tags.
    </Nothing>
  ) : tab === 'songs' ? (
    shown.length ? (
      <ItemList page={page} items={shown} label="Songs" {...select} />
    ) : (
      <NoMatches query={query} onClear={() => setQuery('')} />
    )
  ) : tab === 'albums' ? (
    <AlbumsGrid page={page} albums={shownAlbums} {...select} onOpen={(album) => setLibView({type: 'album', key: album.key})} />
  ) : (
    <ArtistsGrid page={page} artists={shownArtists} query={query} {...select} onOpen={(artist) => setLibView({type: 'artist', key: artist.key})} />
  )
  return (
    <>
      <Head title="Music" caption={`${plural(songs.length, 'song')} · ${durationWords(totalDuration(songs))}`} items={songs} more={more} />
      <Toolbar
        name={tab === 'songs' ? 'Songs' : tab === 'albums' ? 'Albums' : 'Artists'}
        left={
          // the phone's layout has the same three as chips above
          !phone && (
          <Tabs<MusicTab>
            label="Music views"
            idBase="music"
            value={tab}
            onChange={(next) => (setSelecting(false), setLibFilter(next as LibFilter))}
            tabs={[
              {value: 'songs', label: 'Songs', count: songs.length},
              {value: 'albums', label: 'Albums', count: albums.length},
              {value: 'artists', label: 'Artists', count: artists.length},
            ]}
          />
          )
        }
        search={{value: query, onChange: setQuery, placeholder: `Filter ${tab}`}}
        page={page}
        selection={{selecting, setSelecting}}
      />
      <div id="music-panel" role={phone ? undefined : 'tabpanel'} aria-labelledby={phone ? undefined : `music-tab-${tab}`} className="space-body">
        {body}
      </div>
    </>
  )
}

// ---- Videos --------------------------------------------------------------------------------------------------------

type Watched = 'all' | 'part' | 'new'
const watchedChoices: {id: Watched; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'part', label: 'Part watched'},
  {id: 'new', label: 'Not watched'},
]

function VideosPlace() {
  const lib = useLibrary()
  const page = usePage('videos', usePhone())
  const cardSizes = useCardSizes()
  const [query, setQuery] = useState('')
  const [watched, setWatched] = useState<Watched>('all')
  const [selecting, setSelecting] = useState(false)
  const videos = useMemo(() => lib.snapshot.items.filter((item) => item.kind === 'video' && !isSong(item)), [lib.snapshot.items])
  const shown = useMemo(() => matching(videos, query).filter((item) => watched === 'all' || (watched === 'part' ? inProgress(item) : !item.watched && !inProgress(item))), [videos, query, watched])
  const resume = useMemo(() => (watched === 'all' && !query.trim() ? continueWatching(videos) : EMPTY), [videos, watched, query])
  const more = useSpaceActions('video')
  return (
    <>
      <Head title="Videos" caption={`${plural(videos.length, 'video')} · ${durationWords(totalDuration(videos))} · ${formatBytes(videos.reduce((sum, item) => sum + item.size, 0))}`} items={videos} more={more} />
      <Toolbar name="Videos" left={<Chips label="Show" value={watched} options={watchedChoices} onChange={setWatched} />} search={{value: query, onChange: setQuery, placeholder: 'Filter videos'}} page={page} selection={{selecting, setSelecting}} />
      <div className="space-body">
        {!videos.length ? (
          <Nothing icon="video" title="No videos yet">
            Save a video, a channel or a playlist of videos and it shows here.
          </Nothing>
        ) : shown.length ? (
          <ItemList
            page={page}
            items={shown}
            label="Videos"
            card="video"
            selecting={selecting}
            onSelectingChange={setSelecting}
            header={
              resume.length > 0 && (
                <div ref={cardSizes} className="files-top">
                  <ItemSection id="continue" title="Continue watching" kind="video" items={resume} resume />
                </div>
              )
            }
          />
        ) : (
          <NoMatches query={query} onClear={() => (setQuery(''), setWatched('all'))} />
        )}
      </div>
    </>
  )
}

// ---- Photos --------------------------------------------------------------------------------------------------------

function PhotosPlace() {
  const lib = useLibrary()
  const page = usePage('photos', usePhone())
  const [query, setQuery] = useState('')
  const [selecting, setSelecting] = useState(false)
  const photos = useMemo(() => lib.snapshot.items.filter((item) => item.kind === 'image'), [lib.snapshot.items])
  const shown = useMemo(() => matching(photos, query), [photos, query])
  return (
    <>
      <PageHeader title="Photos" caption={`${plural(photos.length, 'photo')} · ${formatBytes(photos.reduce((sum, item) => sum + item.size, 0))}`} />
      <Toolbar name="Photos" search={{value: query, onChange: setQuery, placeholder: 'Filter photos'}} page={page} selection={{selecting, setSelecting}} />
      <div className="space-body">
        {!photos.length ? (
          <Nothing icon="image" title="No photos yet">
            Save a photo post or a picture and it shows here, by month.
          </Nothing>
        ) : shown.length ? (
          <ItemList page={page} items={shown} label="Photos" card="photo" byMonth selecting={selecting} onSelectingChange={setSelecting} />
        ) : (
          <NoMatches query={query} onClear={() => setQuery('')} />
        )}
      </div>
    </>
  )
}

// ---- Playlists -----------------------------------------------------------------------------------------------------

type PlaylistKind = Extract<TileKindFilter, 'all' | 'yours' | 'smart' | 'downloaded'>
const playlistChoices: {id: PlaylistKind; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'yours', label: 'Yours'},
  {id: 'smart', label: 'Smart'},
  {id: 'downloaded', label: 'Downloaded'},
]

function PlaylistsPlace({downloaded}: {downloaded: boolean}) {
  const lib = useLibrary()
  const page = usePage('playlists', usePhone())
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<PlaylistKind>('all')
  const [selecting, setSelecting] = useState(false)
  // "Collections" is this page showing the downloaded ones
  const kind = downloaded ? 'downloaded' : chosen
  const choose = (next: PlaylistKind) => {
    setChosen(next)
    setLibFilter(next === 'downloaded' ? 'collections' : 'playlists')
  }
  const own = lib.playlists.length
  const kept = lib.downloaded.length
  return (
    <>
      <PageHeader
        title="Playlists"
        caption={[own ? `${plural(own, 'playlist')} of yours` : '', kept ? `${kept} downloaded` : ''].filter(Boolean).join(' · ') || 'Yours, smart and downloaded'}
        actions={
          <Button icon="plus" onClick={() => openDialog({type: 'playlistName'})}>
            New playlist
          </Button>
        }
      />
      <Toolbar name="Playlists" left={<Chips label="Show" value={kind} options={playlistChoices} onChange={choose} />} search={{value: query, onChange: setQuery, placeholder: 'Filter playlists'}} page={page} selection={{selecting, setSelecting}} />
      <div className="space-body">
        {kind === 'downloaded' && !kept ? (
          <Nothing icon="queue" title="No downloaded playlists yet">
            Paste a playlist, album or channel link and keep it together. It shows up here.
          </Nothing>
        ) : (
          <PlaylistTiles page={page} songs={lib.snapshot.items} playlists={lib.playlists} query={query} onOpen={openTarget} kindFilter={kind} scopeFolders={false} selecting={selecting} onSelectingChange={setSelecting} />
        )}
      </div>
    </>
  )
}

export function KindPage({kind}: {kind: Kind}) {
  const lib = useLibrary()
  if (!lib.loaded) return <Skeleton rows={9} />
  if (kind === 'videos') return <VideosPlace />
  if (kind === 'photos') return <PhotosPlace />
  if (kind === 'playlists' || kind === 'collections') return <PlaylistsPlace downloaded={kind === 'collections'} />
  return <MusicPlace key={kind} tab={kind} />
}
