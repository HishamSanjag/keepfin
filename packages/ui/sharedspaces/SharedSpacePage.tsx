// A space someone shares with you, read-only: its songs from the copy this PC holds, with "Keep on this PC" and a quiet note when the server is away.
import {useEffect, useMemo, useState} from 'react'
import {formatBytes} from '../format'
import {plural} from '../format'
import {setLibView} from '../library/libNav'
import {Skeleton} from '../library/Skeleton'
import {ItemList} from '../library/ItemList'
import {Toolbar} from '../library/Toolbar'
import {usePage} from '../media/pageStore'
import {usePhone} from '../shell/phone'
import {playAll} from '../player/play'
import {PageHeader} from '../shell/PageHeader'
import {useServerLink} from '../serverLink'
import {Button, EmptyState, Switch} from '../ui/controls'
import {isUnavailable} from './registry'
import {loadSharedSpace, setSharedKept} from './sharedStore'
import type {LibraryItem} from '../../shared/library'

const LEVELS = {view: 'You can listen and watch', add: 'You can add to it', manage: 'You can manage it'} as const

export function SharedSpacePage({id}: {id: string}) {
  const {state} = useServerLink()
  const shared = state?.shared
  const space = shared?.spaces.find((entry) => entry.id === id)
  const [items, setItems] = useState<LibraryItem[]>()
  const [failed, setFailed] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const online = shared?.online ?? false
  const page = usePage(space?.kind === 'music' ? 'songs' : 'files', usePhone(), id)
  const stamp = `${space?.count}:${space?.keptBytes}:${online}:${shared?.updatedAt}`

  // the list is read again whenever the copy changes (a pass, the switch, the server coming or going)
  useEffect(() => {
    if (!space) return
    let live = true
    loadSharedSpace(id).then(
      (result) => live && (setItems(result.items), setFailed(false)),
      () => live && setFailed(true),
    )
    return () => void (live = false)
  }, [id, !!space, stamp])

  const playable = useMemo(() => (items ?? []).filter((item) => !isUnavailable(item.id)), [items, stamp])
  const dimmed = useMemo(() => new Set((items ?? []).filter((item) => isUnavailable(item.id)).map((item) => item.id)), [items, stamp])

  // taken back while open: the page says so and goes home
  useEffect(() => {
    if (shared && !space) setLibView({type: 'home'})
  }, [shared, space])
  if (!space) return <Skeleton rows={6} />

  const header = (
    <PageHeader
      title={space.name}
      crumbs={[{label: 'Library', onSelect: () => setLibView({type: 'home'})}]}
      caption={`From ${space.ownerName} · ${plural(space.count, 'item')} · ${formatBytes(space.bytes)} · ${LEVELS[space.level]}`}
      actions={
        <>
          <Button variant="primary" icon="play" aria-label="Play all" disabled={!playable.length} onClick={() => playAll(playable)}>
            Play
          </Button>
          <Button icon="shuffle" disabled={!playable.length} onClick={() => playAll(playable, true)}>
            Shuffle
          </Button>
        </>
      }
    />
  )
  return (
    <div className="space-view shared-space">
      {header}
      <div className="shared-keep" role="group" aria-label={`Keep on ${words.thisPc}`}>
        <Switch checked={space.kept} label={`Keep on ${words.thisPc}`} onChange={(on) => void setSharedKept(space.id, on)} />
        <span className="muted small">
          {space.kept ? `${formatBytes(space.keptBytes)} of ${formatBytes(space.bytes)} on ${words.thisPc}${space.offlineReady ? ' · plays without the server' : online ? ' · copying…' : ' · waiting for the server'}` : `Copies its files here so they play without the server · ${formatBytes(space.bytes)}`}
        </span>
      </div>
      {!online && <p className="shared-note muted small" role="status">Shared spaces need the server; kept ones play offline.</p>}
      <Toolbar name={space.name} page={page} selection={{selecting, setSelecting}} />
      <div className="space-body">
        {failed ? (
          <EmptyState icon="folder" title="This space could not be read">Try again in a moment.</EmptyState>
        ) : !items ? (
          <Skeleton rows={8} />
        ) : !items.length ? (
          <EmptyState icon="folder" title="Nothing here yet">What {space.ownerName} adds to this space shows up here.</EmptyState>
        ) : (
          <ItemList page={page} items={items} label={space.name} selecting={selecting} onSelectingChange={setSelecting} removed={dimmed} />
        )}
      </div>
    </div>
  )
}
import {words} from '../platformWords'
