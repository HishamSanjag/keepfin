// Home (full mode): the sections of the saved layout in order. Videos, music and photos get equal weight; every section hides when it has
// nothing to show.
import {useMemo} from 'react'
import type {LibraryItem} from '../../shared/library'
import {ItemSection} from '../media/ItemSection'
import {SectionFrame} from '../media/Section'
import {CustomizeButton, PageSections, type SectionViews} from '../media/PageSections'
import {useCardSizes} from '../media/useCardSizes'
import {navigate} from '../nav'
import {usePreference} from '../prefs'
import {isLiveEntry, useAggregate, useIndex, useJob} from '../store'
import {speedLabel} from '../format'
import {Button, EmptyState, InlineAlert, ProgressBar} from '../ui/controls'
import {useCan} from '../server'
import {PageHeader} from '../shell/PageHeader'
import {usePhone} from '../shell/phone'
import {GetStarted} from '../welcome/GetStarted'
import {openDialog} from './dialogState'
import {PasteLinkButton} from './Empty'
import {NewReleasesCard} from './Follow'
import {MixSection} from './HomeMixes'
import {setLibFilter, setLibView, type LibFilter, type LibView} from './libNav'
import {isSong, loadLibrary, useLibrary, useLibrarySettings} from './libStore'
import {useMixes} from './MixPage'
import {continueWatching, sortItems} from './model'
import {MusicVideoSection} from './musicVideos/MusicVideoSection'
import {useMusicVideoRows} from './musicVideos/rows'
import {Skeleton} from './Skeleton'

type Filter = 'all' | 'video' | 'audio' | 'image'
const filters: {id: Filter; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'audio', label: 'Music'},
  {id: 'video', label: 'Videos'},
  {id: 'image', label: 'Photos'},
]
const filterIds = filters.map((entry) => entry.id)

const stateWords: Record<string, string> = {
  queued: 'Waiting',
  preparing: 'Preparing',
  processing: 'Finishing',
  paused: 'Paused',
  downloading: 'Downloading',
}
function LiveJob({id}: {id: string}) {
  const job = useJob(id)
  if (!job) return null
  const percent = job.status === 'downloading' ? job.percent || 0 : 0
  return (
    <li className="dl-now-row">
      <span className="dl-now-title" title={job.title}>
        {job.title}
      </span>
      <span className="muted small tabular">{job.status === 'downloading' ? `${Math.round(percent)}%` : stateWords[job.status] || job.status}</span>
      <ProgressBar
        value={percent}
        label={`Progress of ${job.title}`}
        mode={job.status === 'downloading' ? 'determinate' : 'indeterminate'}
        tone={job.status === 'paused' ? 'paused' : undefined}
      />
    </li>
  )
}

function DownloadingNow() {
  const live = useIndex().filter(isLiveEntry)
  const {speed} = useAggregate()
  if (!live.length) return null
  return (
    <SectionFrame
      id="downloading"
      title="Downloading now"
      count={live.length}
      tools={
        <>
          {speed > 0 && <span className="muted small tabular">{speedLabel(speed)}</span>}
          <button type="button" className="see-all" onClick={() => navigate('Downloads')}>
            All downloads
          </button>
        </>
      }
    >
      <ul className="dl-now" aria-label="Active downloads">
        {live.slice(0, 3).map((entry) => (
          <LiveJob key={entry.id} id={entry.id} />
        ))}
      </ul>
    </SectionFrame>
  )
}

const greeting = () => {
  const hour = new Date().getHours()
  return hour < 5 ? 'Late night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

const go = (view: LibView, filter?: LibFilter) => {
  if (filter) setLibFilter(filter)
  setLibView(view)
  navigate('Library')
}
const seeAll = (filter: LibFilter) => () => go({type: 'home'}, filter)

export function Home() {
  const lib = useLibrary()
  const settings = useLibrarySettings()!
  const mayAdd = useCan('upload')
  const phone = usePhone()
  const cardSizes = useCardSizes()
  const [filter, setFilter] = usePreference<Filter>('keepfin-home-filter', 'all', (value) => filterIds.includes(value as Filter))
  const all = lib.snapshot.items
  // a song's music video is a video: it shows with the Videos
  const musicVideos = useMusicVideoRows()
  const mixes = useMixes(all)
  const rows = useMemo(() => {
    const playable = all.filter((item) => item.kind !== 'other' && !item.missing)
    const newest = sortItems(playable, 'added')
    const kindOf = (item: LibraryItem): Filter => (item.kind === 'image' ? 'image' : isSong(item) ? 'audio' : 'video')
    const seen = new Set<string>()
    const quick: LibraryItem[] = []
    const recent = playable.filter((item) => item.lastPlayedAt).sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
    for (const item of [...recent, ...newest]) {
      if (quick.length >= 14) break
      if (seen.has(item.id) || (filter !== 'all' && kindOf(item) !== filter)) continue
      seen.add(item.id)
      quick.push(item)
    }
    const of = (kind: Filter) => (filter === 'all' || filter === kind ? newest.filter((item) => kindOf(item) === kind) : [])
    return {count: playable.length, hasSongs: playable.some(isSong), quick, resume: filter === 'all' || filter === 'video' ? continueWatching(all) : [], videos: of('video'), music: of('audio'), photos: of('image')}
  }, [all, filter])

  if (!lib.loaded || lib.error)
    return (
      <div className="screen home">
        <PageHeader title="Home" />
        {lib.error ? (
          <InlineAlert
            title="Couldn’t read your library"
            actions={
              <Button size="sm" icon="retry" onClick={() => void loadLibrary(true)}>
                Try again
              </Button>
            }
          >
            {lib.error}
          </InlineAlert>
        ) : (
          <Skeleton rows={7} />
        )}
      </div>
    )
  const empty = !rows.count
  const music = !empty && (filter === 'all' || filter === 'audio')
  const videoRows = filter === 'all' || filter === 'video' ? musicVideos : []
  const nothingForFilter = !empty && !rows.quick.length && !rows.resume.length && !rows.videos.length && !rows.photos.length && !videoRows.length
  const views: SectionViews = {
    downloading: () => <DownloadingNow />,
    'jump-back-in': (style, size) => <ItemSection id="jump-back-in" title="Jump back in" kind="square" style={style} size={size} items={rows.quick} />,
    continue: (style, size) => <ItemSection id="continue" title="Continue watching" kind="video" style={style} size={size} items={rows.resume} resume />,
    mixes: (style, size) => music && <MixSection mixes={mixes.map((entry) => entry.mix)} style={style} size={size} hasSongs={rows.hasSongs} onOpen={(mix) => go({type: 'mix', id: mix.id})} onSeeAll={() => go({type: 'mixes'})} />,
    'new-releases': () => music && <NewReleasesCard />,
    'added-videos': (style, size) => <ItemSection id="added-videos" title="New videos" kind="video" style={style} size={size} items={rows.videos} onSeeAll={seeAll('videos')} />,
    'added-music': (style, size) => <ItemSection id="added-music" title="New music" kind="square" style={style} size={size} items={rows.music} onSeeAll={seeAll('songs')} />,
    'music-videos': (style, size) => <MusicVideoSection rows={videoRows} style={style} size={size} onSeeAll={() => go({type: 'musicVideos'})} />,
    photos: (style, size) => <ItemSection id="photos" title="New photos" kind="photo" style={style} size={size} items={rows.photos} onSeeAll={seeAll('photos')} />,
  }
  return (
    <div className="screen home" ref={cardSizes}>
      <PageHeader title={greeting()} label="Home" actions={!empty && <CustomizeButton page="home" name="Home" phone={phone} />} />
      <GetStarted />
      {!empty && (
        <div className="chips home-filters" role="group" aria-label="Show on Home">
          {filters.map((entry) => (
            <button key={entry.id} type="button" className={`chip${filter === entry.id ? ' on' : ''}`} aria-pressed={filter === entry.id} onClick={() => setFilter(entry.id)}>
              {entry.label}
            </button>
          ))}
        </div>
      )}
      {lib.snapshot.problems.map((problem, index) => (
        <InlineAlert key={index} tone="warning" title="Couldn’t read a folder">
          {problem.message}
        </InlineAlert>
      ))}
      <PageSections page="home" phone={phone} views={views} />
      {empty ? (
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
          Videos, music and photos you save land in spaces, each in its own folder. Paste a link in the search bar to save something, or add files you already
          have.
        </EmptyState>
      ) : (
        nothingForFilter && (
          <p className="muted pane-note">
            Nothing in {filters.find((entry) => entry.id === filter)?.label} yet.{' '}
            <button type="button" className="link-btn" onClick={() => setFilter('all')}>
              Show everything
            </button>
          </p>
        )
      )}
    </div>
  )
}
