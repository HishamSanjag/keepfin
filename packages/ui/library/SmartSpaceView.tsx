// A smart space: what its rules gather right now, playable as a whole. It stores nothing.
import {useMemo, useState} from 'react'
import {describeSmartRules, isKeptSpace, type LibraryItem, type Space} from '../../shared/library'
import {plural} from '../format'
import {playAll} from '../player/play'
import {PageHeader} from '../shell/PageHeader'
import {Button, EmptyState} from '../ui/controls'
import {Menu} from '../ui/Menu'
import {usePage} from '../media/pageStore'
import {usePhone} from '../shell/phone'
import {ItemList} from './ItemList'
import {openDialog} from './dialogState'
import {setLibView} from './libNav'
import {useLibrary, useLibrarySettings} from './libStore'
import {matchesQuery, queryWords} from './model'
import {NoMatches} from './Empty'
import {Skeleton} from './Skeleton'
import {useSmartMatches} from './spacesModel'
import {SpaceMark} from './SpacesHub'
import {Toolbar} from './Toolbar'

export function SmartSpaceView({space}: {space: Space}) {
  const lib = useLibrary()
  const settings = useLibrarySettings()
  const matches = useSmartMatches(space)
  const [query, setQuery] = useState('')
  const [selecting, setSelecting] = useState(false)
  // Quick filters: only the kinds the space really gathers, shown when there are two or more (as in folder spaces)
  const [kind, setKind] = useState<'all' | LibraryItem['kind']>('all')
  const kinds = useMemo(() => {
    const present = new Set(matches.map((item) => item.kind))
    return (['video', 'audio', 'image', 'other'] as const).filter((entry) => present.has(entry))
  }, [matches])
  const shownKind = kinds.length > 1 && kinds.includes(kind as never) ? kind : 'all'
  const words = useMemo(() => queryWords(query), [query])
  const items = useMemo(
    () => matches.filter((item) => (shownKind === 'all' || item.kind === shownKind) && matchesQuery(item, words)),
    [matches, words, shownKind],
  )
  const page = usePage('files', usePhone(), space.id)
  const summary = useMemo(() => {
    if (!space.rules) return 'No rules yet'
    return describeSmartRules(space.rules, (field, value) => {
      if (field === 'collection') return lib.snapshot.collections.find((c) => c.id === value)?.name
      if (field === 'space') return settings?.spaces.find((entry) => entry.id === value)?.name
      return undefined
    })
  }, [space.rules, lib, settings])

  const header = (
    <PageHeader
      title={space.name}
      crumbs={[{label: 'Library', onSelect: () => setLibView({type: 'home'})}]}
      caption={
        <>
          <span className="caption-mark">
            <SpaceMark space={space} size={11} />
          </span>
          <span title={summary}>
            Smart · {plural(matches.length, 'match', 'matches')} · {summary}
          </span>
        </>
      }
      actions={
        <>
          <Button variant="primary" icon="play" aria-label="Play all" disabled={!items.length} onClick={() => playAll(items)}>
            Play
          </Button>
          <Button icon="shuffle" disabled={!items.length} onClick={() => playAll(items, true)}>
            Shuffle
          </Button>
          <Menu
            label={`${space.name} options`}
            items={[
              {label: 'Edit rules…', icon: 'edit', onSelect: () => openDialog({type: 'space', space, section: 'rules'})},
              {label: 'Edit space…', icon: 'edit', onSelect: () => openDialog({type: 'space', space})},
              ...(isKeptSpace(space.id) ? [] : (['separator', {label: 'Remove space…', icon: 'trash', tone: 'danger', onSelect: () => openDialog({type: 'removeSpace', space})}] as const)),
            ]}
          />
        </>
      }
    />
  )
  if (!lib.loaded)
    return (
      <div className="space-view">
        {header}
        <Skeleton rows={8} />
      </div>
    )
  return (
    <div className="space-view">
      {header}
      <Toolbar
        left={
          kinds.length > 1 ? (
            <div className="chips" role="group" aria-label="Show">
              {(['all', ...kinds] as const).map((entry) => (
                <button key={entry} type="button" className={`chip${shownKind === entry ? ' on' : ''}`} aria-pressed={shownKind === entry} onClick={() => setKind(entry)}>
                  {entry === 'all' ? 'All' : entry === 'video' ? 'Videos' : entry === 'audio' ? 'Audio' : entry === 'image' ? 'Images' : 'Other'}
                </button>
              ))}
            </div>
          ) : undefined
        }
        search={{value: query, onChange: setQuery, placeholder: `Filter ${space.name}`}}
        page={page}
        name={space.name}
        selection={{selecting, setSelecting}}
      />
      <div className="space-body">
        {!matches.length ? (
          space.id === 'favorites' ? (
            <EmptyState icon="heart" title="No favorites yet">
              Press the heart on any song or video to keep it here.
            </EmptyState>
          ) : (
            <EmptyState icon="smart" title="Nothing matches yet" actions={<Button icon="edit" onClick={() => openDialog({type: 'space', space, section: 'rules'})}>Edit rules</Button>}>
              This space gathers items by its rules and fills itself as your library grows.
            </EmptyState>
          )
        ) : !items.length ? (
          <NoMatches
            query={query}
            onClear={() => {
              setQuery('')
              setKind('all')
            }}
          />
        ) : (
          <ItemList page={page} items={items} label={`${space.name} matches`} selecting={selecting} onSelectingChange={setSelecting} />
        )}
      </div>
    </div>
  )
}
