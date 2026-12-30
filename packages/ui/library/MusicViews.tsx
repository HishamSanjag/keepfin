import {useMemo} from 'react'
import {restoreOrder, type Collection, type LibraryItem} from '../../shared/library'
import {formatBytes, plural} from '../format'
import {toast} from '../toasts'
import {navigate} from '../nav'
import {playAll} from '../player/play'
import {addToQueue, playNext} from '../player/playerStore'
import {EmptyState, IconButton} from '../ui/controls'
import {Menu, type MenuItem} from '../ui/Menu'
import {startCustomizing} from '../media/customize'
import {PageSections} from '../media/PageSections'
import {usePage, type PageHandle} from '../media/pageStore'
import {ItemSection} from '../media/ItemSection'
import {Section} from '../media/Section'
import {useCardSizes} from '../media/useCardSizes'
import {arrangeAlbums, arrangeArtists} from './arrange'
import {Hero} from './Hero'
import {CollectionDetail} from './CollectionDetail'
import {albumSub, artistSub, OpenCard, OpenRow, sectionCell} from './cells'
import {ArtistFilterBar, checkFailed, CHECK_FAILED_NOTE, isStub, useArtistRows} from './ArtistFollowBar'
import {FollowButton, FollowToggle} from './Follow'
import {usePhone} from '../shell/phone'
import {openDialog} from './dialogState'
import {setLibView} from './libNav'
import {getLibItem, isSong, libraryAct, useLibrary} from './libStore'
import {useKeepEntry} from './keepMenu'
import {
  collectionViews,
  coversOf,
  durationWords,
  folderPlaylists,
  norm,
  queryWords,
  smartItems,
  smartPlaylists,
  smartTitle,
  sortItems,
  totalDuration,
  trackOrder,
  type Album,
  type Artist,
  type SmartId,
} from './model'
import {OpenList, type OpenEntry} from './OpenList'
import {SongList} from './SongList'
import {collectionSubtitle} from './spacesModel'

/**
 * Takes songs out of a playlist of yours (the files and the library keep them). Main removes them from the playlist as it is saved, so a
 * second removal right after the first never brings it back. Undo puts them back where they were.
 */
async function removeFromPlaylist(playlist: Collection, ids: string[]) {
  const before = playlist.itemIds
  const removed = new Set(ids.filter((id) => before.includes(id)))
  if (!removed.size) return
  const result = await libraryAct('collectionRemove', undefined, {id: playlist.id, ids: [...removed]})
  if (!result.ok) return
  toast({
    tone: 'success',
    key: 'library-undo',
    message: removed.size === 1 ? `Removed from “${playlist.name}”` : `Removed ${plural(removed.size, 'song')} from “${playlist.name}”`,
    action: {
      label: 'Undo',
      run: () =>
        void (async () => {
          const added = await libraryAct<Collection>('collectionAdd', undefined, {id: playlist.id, ids: [...removed]})
          if (added.ok) await libraryAct('collectionReorder', undefined, {id: playlist.id, ids: restoreOrder(before, added.value.itemIds, removed)})
        })(),
    },
  })
}

export function songsMenu(songs: LibraryItem[]): MenuItem[] {
  const ids = songs.map((song) => song.id)
  return [
    {label: 'Play', icon: 'play', onSelect: () => playAll(songs)},
    {label: 'Play next', icon: 'skipNext', onSelect: () => playNext(ids)},
    {label: 'Add to queue', icon: 'queue', onSelect: () => addToQueue(ids)},
    {label: 'Add to playlist', icon: 'playlistAdd', onSelect: () => openDialog({type: 'playlistAdd', ids})},
  ]
}

/** Move or copy every item of a collection to another space. */
export function collectionSpaceMenu(id: string, name: string): MenuItem[] {
  return [
    {label: 'Move to space…', icon: 'move', onSelect: () => openDialog({type: 'move', ids: [], collection: {id, name}})},
    {label: 'Copy to space…', icon: 'copy', onSelect: () => openDialog({type: 'move', ids: [], mode: 'copy', collection: {id, name}})},
  ]
}

export type TileKindFilter = 'all' | 'yours' | 'downloaded' | 'smart' | 'folders' | 'mine'
export type SelectProps = {selecting: boolean; onSelectingChange: (on: boolean) => void}

// ---------------------------------------------------------------------------
// Albums and artists
// ---------------------------------------------------------------------------

export function AlbumsGrid({page, albums, onOpen, ...select}: {page: PageHandle; albums: Album[]; onOpen: (album: Album) => void} & SelectProps) {
  const {sort, reverse} = page.list
  const entries = useMemo(
    () =>
      arrangeAlbums(albums, {sort, reverse}).map(
        (album): OpenEntry => ({
          key: album.key,
          title: album.title,
          sub: albumSub(album),
          detail: plural(album.items.length, 'song'),
          art: album.artId ? [album.artId] : [],
          label: `${album.title}, ${albumSub(album)}`,
          items: album.items,
          onOpen: () => onOpen(album),
          menu: () => <Menu label={`More actions for ${album.title}`} items={songsMenu(album.items)} tabbable={false} />,
        }),
      ),
    [albums, sort, reverse],
  )
  return <OpenList page={page} entries={entries} label="Albums" noun="album" {...select} />
}

export function ArtistsGrid({page, artists: everyone, query = '', onOpen, ...select}: {page: PageHandle; artists: Artist[]; query?: string; onOpen: (artist: Artist) => void} & SelectProps) {
  const {filter, rows, failed} = useArtistRows(everyone, query)
  const {sort, reverse} = page.list
  const entries = useMemo(
    () =>
      arrangeArtists(rows, {sort, reverse}).map((artist): OpenEntry => {
        // a followed artist that is not in the library has no page to open and no songs to act on
        const stub = isStub(artist)
        return {
          key: artist.key,
          title: artist.name,
          sub: stub ? 'Not in your library yet' : artistSub(artist),
          note: filter === 'following' && checkFailed(failed, artist) ? CHECK_FAILED_NOTE : undefined,
          art: artist.artId ? [artist.artId] : [],
          icon: 'user',
          items: artist.songs,
          onOpen: () => void (!stub && onOpen(artist)),
          menu: stub ? undefined : () => <Menu label={`More actions for ${artist.name}`} items={songsMenu(artist.songs)} tabbable={false} />,
          follow: <FollowToggle name={artist.name} />,
        }
      }),
    [rows, sort, reverse, filter, failed],
  )
  return <OpenList page={page} entries={entries} label="Artists" noun="artist" round under={40} header={<ArtistFilterBar />} {...select} />
}

export function AlbumDetail({album, ...select}: {album: Album} & SelectProps) {
  const page = usePage('album', usePhone())
  const meta = [
    album.artist,
    album.year,
    plural(album.items.length, 'song'),
    durationWords(album.duration),
    formatBytes(album.items.reduce((sum, item) => sum + item.size, 0)),
    album.discs > 1 ? `${album.discs} discs` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <SongList
      {...select}
      page={page}
      items={album.items}
      label={`Songs on ${album.title}`}
      menu={[
        ...songsMenu(album.items).slice(1),
        ...(album.compilation || !album.artist ? [] : [{label: 'Go to artist', icon: 'user', onSelect: () => (setLibView({type: 'artist', key: norm(album.artist)}), navigate('Library'))}]),
      ]}
      byDisc={album.discs > 1}
      hero={<Hero art={album.artId ? [album.artId] : []} title={album.title} kicker={album.compilation ? 'Compilation' : 'Album'} meta={meta} />}
    />
  )
}

/** An artist: what is played most, the albums and the videos as sections, then every song. */
export function ArtistDetail({artist, onOpenAlbum, ...select}: {artist: Artist; onOpenAlbum: (album: Album) => void} & SelectProps) {
  const phone = usePhone()
  const page = usePage('artist', phone)
  const lib = useLibrary()
  const cardSizes = useCardSizes()
  const songs = useMemo(() => artist.songs.slice().sort((a, b) => (a.album || '').localeCompare(b.album || '') || trackOrder(a, b)), [artist])
  const top = useMemo(() => smartItems('most-played', artist.songs, 10), [artist])
  const videos = useMemo(() => sortItems(lib.snapshot.items.filter((item) => item.kind === 'video' && !isSong(item) && norm(item.artist) === artist.key), 'added'), [lib.snapshot.items, artist.key])
  return (
    <SongList
      {...select}
      page={page}
      items={songs}
      label={`Songs by ${artist.name}`}
      menu={[...songsMenu(songs).slice(1), 'separator', {label: 'Customize artist pages', icon: 'edit', onSelect: () => startCustomizing('artist', 'artist pages', phone)}]}
      followButton={<FollowButton name={artist.name} />}
      heading="All songs"
      hero={<Hero art={artist.artId ? [artist.artId] : []} round title={artist.name} kicker="Artist" meta={artistSub(artist)} />}
      below={
        <div className="detail-sections" ref={cardSizes}>
          <PageSections
            page="artist"
            phone={phone}
            views={{
              'top-songs': (style, size) => <ItemSection id="top-songs" title="Most played" kind="square" items={top} style={style} size={size} />,
              albums: (style, size) => (
                <Section
                  id="albums"
                  title="Albums"
                  kind="square"
                  items={artist.albums}
                  style={style}
                  size={size}
                  itemKey={(album) => album.key}
                  renderItem={(album, index, shape) => {
                    const entry = {
                      state: sectionCell(index),
                      title: album.title,
                      sub: album.year ? String(album.year) : plural(album.items.length, 'song'),
                      art: album.artId ? [album.artId] : [],
                      onOpen: () => onOpenAlbum(album),
                      label: `${album.title}${album.year ? `, ${album.year}` : ''}`,
                    }
                    return shape === 'row' || shape === 'line' ? <OpenRow {...entry} line={shape === 'line'} /> : <OpenCard {...entry} kind={shape === 'tile' ? 'tile' : 'square'} />
                  }}
                />
              ),
              videos: (style, size) => <ItemSection id="videos" title="Videos" kind="video" items={videos} style={style} size={size} />,
            }}
          />
        </div>
      }
    />
  )
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

export type PlaylistTarget = {type: 'playlist'; id: string} | {type: 'smart'; id: SmartId} | {type: 'folder'; folder: string} | {type: 'collection'; id: string}

type Tile = {kind: 'smart' | 'playlist' | 'folder' | 'collection'; id: string; name: string; icon: string; items: LibraryItem[]; target: PlaylistTarget; collection?: Collection}

const kindsOf: Record<TileKindFilter, readonly Tile['kind'][]> = {
  all: ['smart', 'playlist', 'collection', 'folder'],
  mine: ['smart', 'playlist'],
  yours: ['playlist'],
  downloaded: ['collection'],
  smart: ['smart'],
  folders: ['folder'],
}

export function PlaylistTiles({
  page,
  songs,
  playlists,
  query,
  onOpen,
  scopeFolders = true,
  collectionsOnly = false,
  kindFilter = 'all',
  ...select
}: {
  page: PageHandle
  songs: LibraryItem[]
  playlists: Collection[]
  query: string
  onOpen: (target: PlaylistTarget) => void
  scopeFolders?: boolean
  /** Only the downloaded collections (video and mixed spaces have no other playlists). */
  collectionsOnly?: boolean
  /** Narrows a list that mixes kinds: yours, downloaded, smart or folders. */
  kindFilter?: TileKindFilter
} & SelectProps) {
  const lib = useLibrary()
  const {sort, reverse} = page.list
  const entries = useMemo(() => {
    const words = queryWords(query)
    const own = songs.filter(isSong)
    const wants = new Set(collectionsOnly ? (['collection'] as const) : kindsOf[kindFilter])
    const tiles: Tile[] = []
    if (wants.has('smart')) for (const smart of smartPlaylists) tiles.push({kind: 'smart', id: smart.id, name: smart.name, icon: smart.icon, items: smartItems(smart.id, own), target: {type: 'smart', id: smart.id}})
    if (wants.has('playlist'))
      for (const playlist of playlists)
        tiles.push({kind: 'playlist', id: playlist.id, name: playlist.name, icon: 'queue', collection: playlist, items: playlist.itemIds.map(getLibItem).filter((item): item is LibraryItem => !!item), target: {type: 'playlist', id: playlist.id}})
    if (wants.has('collection'))
      for (const view of collectionViews(lib.downloaded, songs)) tiles.push({kind: 'collection', id: view.id, name: view.title, icon: 'queue', collection: lib.downloaded.find((entry) => entry.id === view.id), items: view.items, target: {type: 'collection', id: view.id}})
    if (wants.has('folder') && scopeFolders) for (const folder of folderPlaylists(own, lib.collectedIds)) tiles.push({kind: 'folder', id: folder.folder, name: folder.name, icon: 'folder', items: folder.items, target: {type: 'folder', folder: folder.folder}})
    const shown = tiles.filter((tile) => words.every((word) => norm(tile.name).includes(word)))
    // the smart ones stay first; the rest follow the chosen order
    const newest = (tile: Tile) => tile.items.reduce((latest, item) => Math.max(latest, item.addedAt), 0)
    const by = sort === 'count' ? (a: Tile, b: Tile) => b.items.length - a.items.length : sort === 'added' ? (a: Tile, b: Tile) => newest(b) - newest(a) : (a: Tile, b: Tile) => a.name.localeCompare(b.name)
    const rest = shown.filter((tile) => tile.kind !== 'smart').sort(by)
    if (reverse) rest.reverse()
    const kindWord = {smart: 'Smart · ', playlist: 'Yours · ', folder: 'Folder · ', collection: ''}
    const out = [...shown.filter((tile) => tile.kind === 'smart'), ...rest].map((tile): OpenEntry => {
      const noun = tile.items.some((item) => !isSong(item)) ? 'item' : 'song'
      const count = plural(tile.items.length, noun)
      const extra = tile.kind === 'playlist' || tile.kind === 'collection' ? (['separator', ...collectionSpaceMenu(tile.id, tile.name)] as MenuItem[]) : []
      return {
        key: `${tile.kind}:${tile.id}`,
        title: tile.name,
        sub: tile.kind === 'collection' && tile.collection ? collectionSubtitle(tile.collection, noun, tile.items.length) : `${kindWord[tile.kind]}${count}`,
        art: coversOf(tile.items),
        icon: tile.icon,
        items: tile.items,
        onOpen: () => onOpen(tile.target),
        menu: tile.items.length
          ? () => (
              <>
                <IconButton icon="play" size="sm" tabIndex={-1} label={`Play ${tile.name}`} onClick={() => playAll(tile.items)} />
                <Menu label={`More actions for ${tile.name}`} items={[...songsMenu(tile.items), ...extra]} tabbable={false} />
              </>
            )
          : undefined,
      }
    })
    if (!words.length && !collectionsOnly && kindFilter !== 'downloaded' && kindFilter !== 'smart') out.unshift({key: 'new', title: 'New playlist', sub: 'Collect songs from anywhere', art: [], icon: 'plus', label: 'New playlist', items: [], onOpen: () => openDialog({type: 'playlistName'})})
    return out
  }, [songs, playlists, query, scopeFolders, collectionsOnly, kindFilter, lib.downloaded, lib.collectedIds, sort, reverse])
  if (!entries.length) return <EmptyState icon="search" title={collectionsOnly ? 'No collections match' : 'No playlists match'}>Try a different word.</EmptyState>
  return <OpenList page={page} entries={entries} label="Playlists" noun="playlist" safe {...select} />
}

export function PlaylistDetail({target, songs, playlists, ...select}: {target: PlaylistTarget; songs: LibraryItem[]; playlists: Collection[]} & SelectProps) {
  const lib = useLibrary()
  const page = usePage('playlist', usePhone())
  const keepEntry = useKeepEntry()
  if (target.type === 'smart') {
    const items = smartItems(target.id, songs)
    const info = smartPlaylists.find((entry) => entry.id === target.id)
    return (
      <SongList
        {...select}
        page={page}
        items={items}
        label={smartTitle(target.id)}
        menu={songsMenu(items).slice(1)}
        hero={<Hero art={coversOf(items)} title={smartTitle(target.id)} kicker="Smart playlist" meta={`${info?.blurb ?? ''} ${plural(items.length, 'song')}`.trim()} />}
        empty={
          <EmptyState icon={info?.icon || 'music'} title={target.id === 'favorites' ? 'No favorites yet' : 'Nothing here yet'}>
            {target.id === 'favorites'
              ? 'Press the heart on any song to keep it here.'
              : target.id === 'most-played'
                ? 'Songs you play appear here, most played first.'
                : target.id === 'never-played'
                  ? 'You have played every song at least once.'
                  : 'Newly added songs appear here.'}
          </EmptyState>
        }
      />
    )
  }
  if (target.type === 'collection') return <CollectionDetail id={target.id} {...select} />
  if (target.type === 'folder') {
    const folder = folderPlaylists(songs, lib.collectedIds).find((entry) => entry.folder === target.folder)
    const items = folder?.items || []
    return (
      <SongList
        {...select}
        page={page}
        items={items}
        label={folder?.name || 'Folder'}
        menu={songsMenu(items).slice(1)}
        hero={<Hero art={coversOf(items)} title={folder?.name || 'Folder'} kicker="Folder playlist" meta={`${plural(items.length, 'song')} · ${durationWords(totalDuration(items))}`} />}
      />
    )
  }
  const playlist = playlists.find((entry) => entry.id === target.id)
  if (!playlist) return <EmptyState icon="queue" title="This playlist is gone">It was deleted. Pick another from the list.</EmptyState>
  const items = playlist.itemIds.map(getLibItem).filter((item): item is LibraryItem => !!item)
  const missing = playlist.itemIds.length - items.length
  const save = (itemIds: string[]) => libraryAct('collectionSave', undefined, {collection: {id: playlist.id, name: playlist.name, itemIds}})
  return (
    <SongList
      {...select}
      page={page}
      items={items}
      label={playlist.name}
      menu={[
        ...songsMenu(items).slice(1),
        'separator',
        {label: 'Rename…', icon: 'edit', onSelect: () => openDialog({type: 'playlistName', id: playlist.id})},
        {label: 'Export M3U8…', icon: 'external', disabled: !items.length, onSelect: () => void libraryAct('collectionExport', undefined, {id: playlist.id})},
        {label: 'Move to space…', icon: 'move', disabled: !items.length, onSelect: () => openDialog({type: 'move', ids: [], collection: {id: playlist.id, name: playlist.name}})},
        {label: 'Copy to space…', icon: 'copy', disabled: !items.length, onSelect: () => openDialog({type: 'move', ids: [], mode: 'copy', collection: {id: playlist.id, name: playlist.name}})},
        ...keepEntry('playlist', playlist.id),
        'separator',
        {label: 'Delete playlist', icon: 'trash', tone: 'danger', onSelect: () => openDialog({type: 'playlistDelete', id: playlist.id})},
      ]}
      onReorder={(ids) => void save([...ids, ...playlist.itemIds.filter((id) => !ids.includes(id) && !getLibItem(id))])}
      onRemove={(ids) => void removeFromPlaylist(playlist, ids)}
      hero={<Hero art={coversOf(items)} title={playlist.name} kicker="Playlist" meta={`${plural(items.length, 'song')} · ${durationWords(totalDuration(items))}${missing ? ` · ${plural(missing, 'song')} no longer in your library` : ''}`} />}
      empty={
        <EmptyState icon="playlistAdd" title="This playlist is empty">
          Open Songs, pick a few and choose <strong>Add to playlist</strong>.
        </EmptyState>
      }
    />
  )
}

