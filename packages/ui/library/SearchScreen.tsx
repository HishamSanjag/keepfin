// Search: your library first, then a way to look online. "All" shows the likeliest thing and a few of each kind; a kind on its own shows every
// hit in the same list its place has. A link in the box is a download, not a search.
import {useDeferredValue, useEffect, useMemo, useState, type ReactNode} from 'react'
import type {Collection, MusicVideoRow} from '../../shared/library'
import {plural} from '../format'
import {navigate} from '../nav'
import {ItemSection} from '../media/ItemSection'
import {CustomizeButton, PageSections} from '../media/PageSections'
import {usePage} from '../media/pageStore'
import {Section} from '../media/Section'
import {useCardSizes} from '../media/useCardSizes'
import {playAll, playItem} from '../player/play'
import {focusSearch} from '../shell/AppBar'
import {PageHeader} from '../shell/PageHeader'
import {usePhone} from '../shell/phone'
import {openPlace, placeIcons, type NavPlace} from '../shell/places'
import {Button, EmptyState, IconButton} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {Art, Mosaic} from './Art'
import {albumSub, artistSub} from './cells'
import {ItemList} from './ItemList'
import {openItem} from './LibraryHome'
import {setLibView, type LibView} from './libNav'
import {useLibrary} from './libStore'
import {AlbumsGrid, ArtistsGrid, PlaylistTiles} from './MusicViews'
import {MusicVideoSection} from './musicVideos/MusicVideoSection'
import {matchingRows, useMusicVideoRows} from './musicVideos/rows'
import {queryWords} from './model'
import {routeLinks} from './OmniBox'
import {forgetSearch, forgetSearches, keepSearch, useRecentSearches} from './recentSearches'
import {searchFor, searchPool, topOf, type Found, type Top} from './searchLogic'
import {getSearchQuery, setSearchQuery, useSearchQuery, youtubeSearchLink} from './searchStore'
import {Skeleton} from './Skeleton'
import {Toolbar} from './Toolbar'

type Filter = 'all' | 'songs' | 'artists' | 'albums' | 'videos' | 'playlists' | 'photos'
const filters: {id: Filter; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'songs', label: 'Songs'},
  {id: 'artists', label: 'Artists'},
  {id: 'albums', label: 'Albums'},
  {id: 'videos', label: 'Videos'},
  {id: 'playlists', label: 'Playlists'},
  {id: 'photos', label: 'Photos'},
]
const browse: NavPlace[] = ['Music', 'Videos', 'Photos', 'Playlists']

/** Opening something says the search was a good one. */
const open = (view: LibView) => {
  keepSearch(getSearchQuery())
  setLibView(view)
  navigate('Library')
}
const openCollection = (entry: Collection) => open(entry.kind === 'own' ? {type: 'playlist', id: entry.id} : {type: 'collection', id: entry.id})

function useCoverOf() {
  const lib = useLibrary()
  return (entry: Collection) => {
    const first = (entry.coverItemId && lib.byId.get(entry.coverItemId)) || entry.itemIds.map((id) => lib.byId.get(id)).find((item) => item?.hasArt)
    return first && first.hasArt ? [first.id] : []
  }
}

function TopResult({top}: {top: Top}) {
  const coverOf = useCoverOf()
  const lib = useLibrary()
  const show = (() => {
    switch (top.type) {
      case 'artist':
        return {title: top.artist.name, sub: `Artist · ${artistSub(top.artist)}`, art: <Mosaic ids={top.artist.artId ? [top.artist.artId] : []} />, round: true, onOpen: () => open({type: 'artist', key: top.artist.key}), onPlay: () => playAll(top.artist.songs)}
      case 'album':
        return {title: top.album.title, sub: `Album · ${albumSub(top.album)}`, art: <Mosaic ids={top.album.artId ? [top.album.artId] : []} />, onOpen: () => open({type: 'album', key: top.album.key}), onPlay: () => playAll(top.album.items)}
      case 'playlist': {
        const items = top.playlist.itemIds.map((id) => lib.byId.get(id)).filter((item) => !!item)
        return {title: top.playlist.name, sub: `Playlist · ${plural(items.length, 'item')}`, art: <Mosaic ids={coverOf(top.playlist)} />, onOpen: () => openCollection(top.playlist), onPlay: () => playAll(items)}
      }
      case 'item': {
        const play = () => (keepSearch(getSearchQuery()), playItem(top.item, [top.item]))
        return {title: top.item.title, sub: [top.item.kind === 'video' ? 'Video' : 'Song', top.item.artist].filter(Boolean).join(' · '), art: <Art id={top.item.id} hasArt={top.item.hasArt} kind={top.item.kind} label={top.item.title} size={30} />, onOpen: play, onPlay: play}
      }
    }
  })()
  return (
    <section className="top-result" aria-label="Top result">
      <button type="button" className="top-result-main" aria-label={`${show.title}, ${show.sub}`} onClick={show.onOpen}>
        <span className={`top-result-art${show.round ? ' round' : ''}`}>{show.art}</span>
        <span className="top-result-words">
          <span className="top-result-kicker">Top result</span>
          <strong>{show.title}</strong>
          <span className="muted">{show.sub}</span>
        </span>
      </button>
      <IconButton icon="play" className="top-result-play" label={`Play ${show.title}`} onClick={show.onPlay} />
    </section>
  )
}

function Online({text}: {text: string}) {
  return (
    <section className="online-card" aria-label="On YouTube">
      <span className="online-icon">
        <Icon name="globe" size={20} />
      </span>
      <span className="online-text">
        <strong>Search YouTube for “{text}”</strong>
        <span className="muted small">Opens the results in the download picker, where you choose what to keep.</span>
      </span>
      <Button icon="search" onClick={() => (keepSearch(text), routeLinks(youtubeSearchLink(text)))} aria-label={`Search YouTube for ${text}`}>
        Search YouTube
      </Button>
    </section>
  )
}

/** Before anything is typed: what was looked for before, and the places to look around. */
function Start() {
  const recent = useRecentSearches()
  return (
    <>
      {recent.length > 0 && (
        <section className="media-section" aria-label="Recent searches">
          <header className="shelf-head">
            <h3 className="shelf-title">Recent searches</h3>
            <button type="button" className="see-all" onClick={forgetSearches}>
              Clear all
            </button>
          </header>
          <ul className="recent-searches">
            {recent.map((entry) => (
              <li key={entry}>
                <button type="button" className="recent-search" onClick={() => setSearchQuery(entry)}>
                  <Icon name="clock" size={15} />
                  <span>{entry}</span>
                </button>
                <IconButton icon="close" size="sm" label={`Forget ${entry}`} onClick={() => forgetSearch(entry)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="media-section" aria-label="Look around">
        <h3 className="shelf-title">Look around</h3>
        <div className="browse">
          {browse.map((place) => (
            <button key={place} type="button" className="browse-tile" onClick={() => openPlace(place)}>
              <Icon name={placeIcons[place]} size={22} />
              <strong>{place}</strong>
            </button>
          ))}
        </div>
      </section>
    </>
  )
}

/** Every hit of one kind, in the list its place has. */
function KindResults({kind, found, musicVideos}: {kind: Exclude<Filter, 'all'>; found: Found; musicVideos: readonly MusicVideoRow[]}) {
  const page = usePage(kind, usePhone())
  const lib = useLibrary()
  const [selecting, setSelecting] = useState(false)
  const select = {selecting, onSelectingChange: setSelecting}
  const cardSizes = useCardSizes()
  // a song's music video is a video too
  const extra = kind === 'videos' && musicVideos.length > 0 && (
    <div className="files-top" ref={cardSizes}>
      <MusicVideoSection rows={musicVideos} />
    </div>
  )
  const count = found[kind].length + (extra ? musicVideos.length : 0)
  const name = filters.find((entry) => entry.id === kind)!.label
  const list: Record<typeof kind, () => ReactNode> = {
    songs: () => <ItemList page={page} items={found.songs} label="Songs" {...select} />,
    videos: () => (found.videos.length ? <ItemList page={page} items={found.videos} label="Videos" card="video" header={extra} {...select} /> : <div className="lib-scroll-pane">{extra}</div>),
    photos: () => <ItemList page={page} items={found.photos} label="Photos" card="photo" {...select} />,
    albums: () => <AlbumsGrid page={page} albums={found.albums} onOpen={(album) => open({type: 'album', key: album.key})} {...select} />,
    artists: () => <ArtistsGrid page={page} artists={found.artists} onOpen={(artist) => open({type: 'artist', key: artist.key})} {...select} />,
    playlists: () => (
      <PlaylistTiles
        page={page}
        songs={lib.snapshot.items}
        playlists={found.playlists.filter((entry) => entry.kind === 'own')}
        query={getSearchQuery()}
        scopeFolders={false}
        onOpen={(target) => (target.type === 'playlist' || target.type === 'collection' ? open({type: target.type, id: target.id}) : target.type === 'smart' && open({type: 'smart', id: target.id}))}
        {...select}
      />
    ),
  }
  return (
    <>
      <Toolbar name={name} left={<span className="muted tabular">{plural(count, 'result')}</span>} page={page} selection={{selecting, setSelecting}} />
      <div className="space-body">{count || kind === 'playlists' ? list[kind]() : <EmptyState icon="search" title={`No ${name.toLowerCase()} match`}>Try fewer words, or look at another kind.</EmptyState>}</div>
    </>
  )
}

export function SearchScreen() {
  const lib = useLibrary()
  const cardSizes = useCardSizes()
  const phone = usePhone()
  const query = useSearchQuery()
  const [filter, setFilter] = useState<Filter>('all')
  const musicVideoRows = useMusicVideoRows()
  const coverOf = useCoverOf()
  const text = useDeferredValue(query).trim()
  const pool = useMemo(() => searchPool(lib.snapshot.items, [...lib.playlists, ...lib.downloaded]), [lib.snapshot.items, lib.playlists, lib.downloaded])
  const found = useMemo(() => searchFor(pool, text), [pool, text])
  // a song's music video is a video too
  const musicVideos = useMemo(() => matchingRows(musicVideoRows, queryWords(text)), [musicVideoRows, text])
  const top = useMemo(() => found && topOf(found, text), [found, text])
  const total = found ? Object.values(found).reduce((sum, list) => sum + list.length, 0) + musicVideos.length : 0

  // The search field is the app bar's; arriving here without a word puts the cursor in it.
  useEffect(() => {
    if (!getSearchQuery()) focusSearch()
  }, [])
  // a new search starts from everything again
  const started = !!found
  useEffect(() => {
    if (!started) setFilter('all')
  }, [started])

  const chips = (
    <div className="chips" role="group" aria-label="Filter results">
      {filters.map((entry) => (
        <button key={entry.id} type="button" className={`chip${filter === entry.id ? ' on' : ''}`} aria-pressed={filter === entry.id} onClick={() => setFilter(entry.id)}>
          {entry.label}
        </button>
      ))}
    </div>
  )
  if (found && filter !== 'all')
    return (
      <div className="screen lib-shell search-screen">
        <div className="space-view">
          <PageHeader title={`Results for “${text}”`} label="Search" />
          {chips}
          <KindResults key={filter} kind={filter} found={found} musicVideos={musicVideos} />
        </div>
      </div>
    )
  return (
    <div className="screen home search-screen" ref={cardSizes}>
      <PageHeader title={found ? `Results for “${text}”` : 'Search'} label="Search" caption={found ? undefined : 'Your library first. Paste a link in the search bar any time to download it.'} actions={found && total > 0 && <CustomizeButton page="search" name="Search" phone={phone} />} />
      {!lib.loaded ? (
        <Skeleton rows={5} />
      ) : !found ? (
        <Start />
      ) : (
        <>
          {chips}
          {total === 0 && (
            <p className="muted pane-note" role="status">
              Nothing in your library matches “{text}”.
            </p>
          )}
          {top && <TopResult top={top} />}
          <PageSections
            page="search"
            phone={phone}
            views={{
              songs: (style, size) => <ItemSection id="songs" title="Songs" count={found.songs.length} kind="square" items={found.songs} style={style} size={size} onSeeAll={() => setFilter('songs')} />,
              artists: (style, size) => (
                <Section
                  id="artists"
                  title="Artists"
                  count={found.artists.length}
                  kind="round"
                  items={found.artists}
                  style={style}
                  size={size}
                  onSeeAll={() => setFilter('artists')}
                  itemKey={(artist) => artist.key}
                  renderItem={(artist, index, shape) => openItem(index, shape, {round: true, title: artist.name, sub: plural(artist.songs.length, 'song'), art: artist.artId ? [artist.artId] : [], icon: 'user', onOpen: () => open({type: 'artist', key: artist.key})})}
                />
              ),
              albums: (style, size) => (
                <Section
                  id="albums"
                  title="Albums"
                  count={found.albums.length}
                  kind="square"
                  items={found.albums}
                  style={style}
                  size={size}
                  onSeeAll={() => setFilter('albums')}
                  itemKey={(album) => album.key}
                  renderItem={(album, index, shape) => openItem(index, shape, {title: album.title, sub: album.artist, art: album.artId ? [album.artId] : [], label: `${album.title}, ${album.artist}`, onOpen: () => open({type: 'album', key: album.key})})}
                />
              ),
              videos: (style, size) => (
                <>
                  <ItemSection id="videos" title="Videos" count={found.videos.length} kind="video" items={found.videos} style={style} size={size} onSeeAll={() => setFilter('videos')} />
                  <MusicVideoSection rows={musicVideos} style={style} size={size} />
                </>
              ),
              playlists: (style, size) => (
                <Section
                  id="playlists"
                  title="Playlists"
                  count={found.playlists.length}
                  kind="square"
                  items={found.playlists}
                  style={style}
                  size={size}
                  onSeeAll={() => setFilter('playlists')}
                  itemKey={(entry) => entry.id}
                  renderItem={(entry, index, shape) => openItem(index, shape, {title: entry.name, sub: plural(entry.itemIds.length, 'item'), art: coverOf(entry), icon: 'queue', label: `${entry.name}, ${entry.kind === 'own' ? 'playlist' : 'collection'}`, onOpen: () => openCollection(entry)})}
                />
              ),
              photos: (style, size) => <ItemSection id="photos" title="Photos" count={found.photos.length} kind="photo" items={found.photos} style={style} size={size} onSeeAll={() => setFilter('photos')} />,
            }}
          />
          <Online text={text} />
        </>
      )}
    </div>
  )
}
