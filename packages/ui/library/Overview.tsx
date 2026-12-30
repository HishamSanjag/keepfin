// What the Library tab shows before something is opened: the Library itself (its sections, LibraryHome.tsx), one of its places (KindPage.tsx)
// or all spaces.
import {CustomizeButton} from '../media/PageSections'
import {useCardSizes} from '../media/useCardSizes'
import {plural} from '../format'
import {PageHeader} from '../shell/PageHeader'
import {usePhone} from '../shell/phone'
import {Button, InlineAlert} from '../ui/controls'
import {DeviceMusicCard} from './DeviceMusicCard'
import {KindPage} from './KindPage'
import {LibraryHome} from './LibraryHome'
import {libFilters, setLibFilter, useLibFilter} from './libNav'
import {loadLibrary, useLibrary} from './libStore'
import {Skeleton} from './Skeleton'
import {AllSpaces} from './SpacesHub'

/** On the phone's layout, which has no sidebar, the places are chips under the Library's name. */
function PlaceChips() {
  const filter = useLibFilter()
  return (
    <div className="chips lib-filter-row" role="group" aria-label="Show in Library">
      {libFilters.map((entry) => (
        <button key={entry.id} type="button" className={`chip${filter === entry.id ? ' on' : ''}`} aria-pressed={filter === entry.id} onClick={() => setLibFilter(entry.id)}>
          {entry.label}
        </button>
      ))}
    </div>
  )
}

export function Overview() {
  const lib = useLibrary()
  const filter = useLibFilter()
  const cardSizes = useCardSizes()
  const phone = usePhone()
  const problems = lib.snapshot.problems.map((problem, index) => (
    <InlineAlert key={index} tone="warning" title="Couldn’t read a folder">
      {problem.message}
    </InlineAlert>
  ))
  if (lib.error)
    return (
      <div className="lib-page">
        <PageHeader title="Library" />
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
      </div>
    )
  if (filter === 'spaces')
    return (
      <div className="space-view">
        {phone && <PlaceChips />}
        {problems}
        <AllSpaces />
      </div>
    )
  if (filter !== 'all')
    return (
      <div className="space-view">
        {phone && <PlaceChips />}
        {problems}
        <KindPage kind={filter} />
      </div>
    )
  const count = lib.snapshot.items.length
  return (
    <div className="lib-page library-home" ref={cardSizes}>
      <PageHeader title="Library" caption={count ? `${plural(count, 'item')} in every space` : 'Everything you keep'} actions={count > 0 && <CustomizeButton page="library" name="Library" phone={phone} />} />
      {phone && <PlaceChips />}
      {problems}
      <DeviceMusicCard />
      {lib.loaded ? <LibraryHome phone={phone} /> : <Skeleton rows={7} />}
    </div>
  )
}
