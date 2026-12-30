// "Made from your listening": one mix as a playlist, or all of them. The shared core decides what a mix holds.
import {useMemo, useState} from 'react'
import {homeMixes, type Mix} from '../../shared/core/home'
import type {LibraryItem} from '../../shared/library'
import {ItemSection} from '../media/ItemSection'
import {usePage} from '../media/pageStore'
import {useCardSizes} from '../media/useCardSizes'
import {plural} from '../format'
import {PageHeader} from '../shell/PageHeader'
import {usePhone} from '../shell/phone'
import {EmptyState} from '../ui/controls'
import {Hero} from './Hero'
import {setLibView, type MixId} from './libNav'
import {isSong, useLibrary} from './libStore'
import {coversOf, durationWords, totalDuration} from './model'
import {songsMenu} from './MusicViews'
import {Skeleton} from './Skeleton'
import {SongList} from './SongList'

/** Every mix of the library as it is now, with its songs. */
export function useMixes(items: readonly LibraryItem[]): {mix: Mix; songs: LibraryItem[]}[] {
  return useMemo(() => {
    const songs = items.filter((item) => isSong(item) && !item.missing)
    const byId = new Map(songs.map((item) => [item.id, item]))
    const mixes = homeMixes(songs.map((item) => ({id: item.id, artist: item.artist || item.albumArtist, plays: item.plays, lastPlayedAt: item.lastPlayedAt, addedAt: item.addedAt, favorite: item.favorite})))
    return mixes.map((mix) => ({mix, songs: mix.ids.map((id) => byId.get(id)).filter((item): item is LibraryItem => !!item)}))
  }, [items])
}

export function MixPage({id}: {id?: MixId}) {
  const lib = useLibrary()
  const mixes = useMixes(lib.snapshot.items)
  const page = usePage('playlist', usePhone())
  const cardSizes = useCardSizes()
  const [selecting, setSelecting] = useState(false)
  if (!lib.loaded) return <Skeleton rows={6} />
  const found = id && mixes.find((entry) => entry.mix.id === id)
  if (!id)
    return (
      <div className="lib-page" ref={cardSizes}>
        <PageHeader title="Made from your listening" caption="Mixes update as you play" />
        {mixes.map(({mix, songs}) => (
          <ItemSection key={mix.id} id={mix.id} title={mix.title} blurb={mix.blurb} kind="square" items={songs} onSeeAll={() => setLibView({type: 'mix', id: mix.id})} />
        ))}
      </div>
    )
  const songs = found ? found.songs : []
  return (
    <div className="space-view">
      <div className="space-body">
        <SongList
          page={page}
          items={songs}
          label={found ? found.mix.title : 'Mix'}
          menu={songsMenu(songs).slice(1)}
          selecting={selecting}
          onSelectingChange={setSelecting}
          hero={<Hero art={coversOf(songs)} title={found ? found.mix.title : 'This mix is empty'} kicker="Mix" meta={found ? `${found.mix.blurb} · ${plural(songs.length, 'song')} · ${durationWords(totalDuration(songs))}` : 'Play some music first'} />}
          empty={
            <EmptyState icon="music" title="Nothing in this mix yet">
              It fills itself as you play and keep songs.
            </EmptyState>
          }
        />
      </div>
    </div>
  )
}
