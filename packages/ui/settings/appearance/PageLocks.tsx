import {lockAllPages, setAllPages, setPageLocked, useAllPages} from '../../media/pageStore'
import {allPages, readPage, type PageId} from '../../../shared/core/pages'
import {Badge, Button, ConfirmInline} from '../../ui/controls'
import {Icon} from '../../ui/Icon'
import {isChangedPage, pageSummary} from './pageWords'

const icons: Record<PageId, string> = {
  home: 'home',
  library: 'library',
  search: 'search',
  songs: 'music',
  albums: 'disc',
  artists: 'mic',
  videos: 'video',
  photos: 'image',
  playlists: 'queue',
  space: 'folder',
  files: 'layers',
  album: 'disc',
  artist: 'user',
  playlist: 'playlistAdd',
  downloads: 'download',
}

export function PageLocks({phone}: {phone: boolean}) {
  const pages = useAllPages(phone)
  const resetAll = () => setAllPages(allPages.map(({id}) => readPage(id, phone, undefined)), phone)
  return (
    <section className="settings-group" aria-label="Pages" id="setting-page-locks">
      <header>
        <h3>Pages</h3>
        <p>A locked page never changes by accident. Unlock it here, or with View or Customize on the page itself.</p>
      </header>
      <ul className="page-locks">
        {pages.map((state, index) => {
          const {label} = allPages[index]
          const word = state.locked ? 'Locked' : 'Unlocked'
          return (
            <li key={state.page}>
              <Icon name={icons[state.page]} size={16} />
              <span className="page-lock-text">
                <span className="page-lock-name">
                  {label}
                  {isChangedPage(state, phone) && <Badge tone="accent">Changed</Badge>}
                </span>
                <span className="page-lock-summary">{pageSummary(state, phone)}</span>
              </span>
              <button
                type="button"
                className={`page-lock${state.locked ? '' : ' open'}`}
                aria-label={`${label}: ${word}`}
                title={state.locked ? `Unlock ${label}` : `Lock ${label}`}
                onClick={() => setPageLocked(state.page, phone, undefined, !state.locked)}
              >
                <Icon name={state.locked ? 'lock' : 'lockOpen'} size={14} />
                {word}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="page-locks-foot">
        <Button size="sm" icon="lock" onClick={() => lockAllPages(true, phone)}>
          Lock all pages
        </Button>
        <ConfirmInline label="Reset all pages" confirmLabel="Reset" prompt="Put every page back to how it came?" onConfirm={resetAll} />
      </div>
    </section>
  )
}
