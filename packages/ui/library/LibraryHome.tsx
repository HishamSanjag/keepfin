// The Library itself: its sections in the saved order. Every section leads to a place or a page of its own and hides when it is empty.
import {useMemo, type ReactNode} from 'react'
import {collectionKindWords, type Collection} from '../../shared/library'
import {ItemSection} from '../media/ItemSection'
import {Section, type Shape} from '../media/Section'
import {PageSections, type SectionViews} from '../media/PageSections'
import {plural} from '../format'
import {Button, EmptyState} from '../ui/controls'
import {albumSub, artistSub, OpenCard, OpenRow, sectionCell} from './cells'
import {useCan} from '../server'
import {openDialog} from './dialogState'
import {PasteLinkButton} from './Empty'
import {setLibFilter, setLibView} from './libNav'
import {getLibItem, isSong, useLibrary, useLibrarySettings} from './libStore'
import {coversOf, groupAlbums, groupArtists, sortItems} from './model'
import {SpacesHub} from './SpacesHub'

const NEW_PLAYLIST = 'new'

function coverOf(collection: Collection, byId: ReturnType<typeof useLibrary>['byId']) {
  const own = collection.coverItemId && byId.get(collection.coverItemId)
  if (own && own.hasArt) return [own.id]
  return coversOf(collection.itemIds.map((id) => byId.get(id)))
}

type Entry = {title: string; sub?: string; art?: string[]; icon?: string; round?: boolean; onOpen: () => void; label?: string}

/** One thing that opens, in the shape its section has. */
export function openItem(index: number, shape: Shape, {round, ...entry}: Entry): ReactNode {
  const state = sectionCell(index)
  if (shape === 'row' || shape === 'line') return <OpenRow {...entry} state={state} round={round} line={shape === 'line'} />
  return <OpenCard {...entry} state={state} kind={shape === 'tile' ? 'tile' : round ? 'round' : 'square'} />
}

export function LibraryHome({phone}: {phone: boolean}) {
  const lib = useLibrary()
  const settings = useLibrarySettings()!
  const mayAdd = useCan('upload')
  const all = lib.snapshot.items
  const rows = useMemo(() => {
    const playable = sortItems(
      all.filter((item) => (item.kind === 'video' || item.kind === 'audio' || item.kind === 'image') && !item.missing),
      'added',
    )
    const songs = playable.filter(isSong)
    const albums = groupAlbums(songs)
    return {
      albums,
      artists: groupArtists(songs, albums),
      // a video kept in a music space is a song, so the videos here are the others
      videos: playable.filter((item) => item.kind === 'video' && !isSong(item)),
      photos: playable.filter((item) => item.kind === 'image'),
    }
  }, [all])

  const views: SectionViews = {
    spaces: () => <SpacesHub />,
    playlists: (style, size) => (
      <Section
        id="playlists"
        title="Playlists"
        kind="square"
        style={style}
        size={size}
        items={[NEW_PLAYLIST, ...lib.playlists]}
        itemKey={(playlist) => (typeof playlist === 'string' ? playlist : playlist.id)}
        onSeeAll={() => setLibFilter('playlists')}
        renderItem={(playlist, index, shape) =>
          openItem(
            index,
            shape,
            typeof playlist === 'string'
              ? {title: 'New playlist', sub: 'Collect songs from anywhere', icon: 'plus', onOpen: () => openDialog({type: 'playlistName'}), label: 'New playlist'}
              : {title: playlist.name, sub: `Yours · ${plural(playlist.itemIds.filter((id) => getLibItem(id)).length, 'song')}`, art: coverOf(playlist, lib.byId), icon: 'queue', onOpen: () => setLibView({type: 'playlist', id: playlist.id})},
          )
        }
      />
    ),
    albums: (style, size) => (
      <Section
        id="albums"
        title="Albums"
        kind="square"
        style={style}
        size={size}
        items={rows.albums}
        itemKey={(album) => album.key}
        onSeeAll={() => setLibFilter('albums')}
        renderItem={(album, index, shape) => openItem(index, shape, {title: album.title, sub: albumSub(album), art: album.artId ? [album.artId] : [], onOpen: () => setLibView({type: 'album', key: album.key}), label: `${album.title}, ${albumSub(album)}`})}
      />
    ),
    artists: (style, size) => (
      <Section
        id="artists"
        title="Artists"
        kind="round"
        style={style}
        size={size}
        items={rows.artists}
        itemKey={(artist) => artist.key}
        onSeeAll={() => setLibFilter('artists')}
        renderItem={(artist, index, shape) => openItem(index, shape, {round: true, title: artist.name, sub: artistSub(artist), art: artist.artId ? [artist.artId] : [], icon: 'user', onOpen: () => setLibView({type: 'artist', key: artist.key})})}
      />
    ),
    videos: (style, size) => <ItemSection id="videos" title="Videos" kind="video" style={style} size={size} items={rows.videos} onSeeAll={() => setLibFilter('videos')} />,
    photos: (style, size) => <ItemSection id="photos" title="Photos" kind="photo" style={style} size={size} items={rows.photos} onSeeAll={() => setLibFilter('photos')} />,
    collections: (style, size) => (
      <Section
        id="collections"
        title="Downloaded collections"
        kind="square"
        style={style}
        size={size}
        items={lib.downloaded}
        itemKey={(collection) => collection.id}
        onSeeAll={() => setLibFilter('collections')}
        renderItem={(collection, index, shape) => openItem(index, shape, {title: collection.name, sub: `${collectionKindWords(collection.kind)} · ${plural(collection.itemIds.length, 'item')}`, art: coverOf(collection, lib.byId), icon: 'queue', onOpen: () => setLibView({type: 'collection', id: collection.id})})}
      />
    ),
  }

  return (
    <>
      <PageSections page="library" phone={phone} views={views} />
      {!all.length && (
        <EmptyState
          icon="library"
          title="Your library starts here"
          actions={
            <>
              <PasteLinkButton />
              {mayAdd && (
                <Button icon="plus" onClick={() => openDialog({type: 'import', space: settings.routes.music})}>
                  Add files
                </Button>
              )}
            </>
          }
        >
          Everything Keepfin saves lands in a space: Music for songs, Videos for films, Downloads for the rest. Paste a link to save something, or add files you
          already have.
        </EmptyState>
      )}
    </>
  )
}
