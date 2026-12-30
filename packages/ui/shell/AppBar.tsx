// The bar at the top of the window, the same on every page: the sidebar button and the logo, Back and Forward, the search, and at the end
// updates, activity and the person. In the desktop app it is also the window's title bar: any empty part of it moves the window, and the
// system's own buttons lie at its end (Windows) or its start (Mac), see apps/desktop/windowFrame.ts.
import {useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent} from 'react'
import {focusCapture} from '../capture/useCapture'
import {extractLinks} from '../format'
import {goBack, goForward, useHistorySteps} from '../history'
import {routeLinks} from '../library/OmniBox'
import {keepSearch} from '../library/recentSearches'
import {setSearchQuery, useSearchQuery} from '../library/searchStore'
import {native, onPush, serverMode} from '../bridge'
import {navigate, useNav} from '../nav'
import {macKeys, shortcut} from '../platformWords'
import {Icon} from '../ui/Icon'
import {IconButton} from '../ui/controls'
import {Activity} from './Activity'
import {toggleRail, useRailMode} from './layoutState'
import {PersonMenu} from './PersonMenu'
import {LinkButton, useLinkMenu} from './LinkButton'
import {StatusPill} from './StatusPill'
import {serverLinkAvailable} from '../serverLink'
import {UpdateIndicator} from './UpdateIndicator'

export const SEARCH_ID = 'app-search'

/** Moves the cursor into the global search (Ctrl+K and "/"). Returns false when this mode has no search. */
export function focusSearch() {
  const input = document.getElementById(SEARCH_ID) as HTMLInputElement | null
  if (!input) return false
  input.focus()
  input.select()
  return true
}

/** The global search: text opens Search as you type, a link goes to the download picker. */
export function GlobalSearch() {
  const query = useSearchQuery()
  const {tab} = useNav()
  const input = useRef<HTMLInputElement>(null)
  const change = (value: string) => {
    setSearchQuery(value)
    if (value.trim() && !extractLinks(value).length && tab !== 'Search') navigate('Search')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = query.trim()
    if (!text) return
    if (routeLinks(text)) return setSearchQuery('')
    keepSearch(text)
    if (tab !== 'Search') navigate('Search')
  }
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text/plain')
    if (!extractLinks(text).length) return
    event.preventDefault()
    routeLinks(text)
    setSearchQuery('')
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return
    if (query) {
      event.stopPropagation()
      setSearchQuery('')
    } else input.current?.blur()
  }
  return (
    <form className="app-search" role="search" onSubmit={submit}>
      <Icon name={extractLinks(query).length ? 'link' : 'search'} size={16} />
      <input
        ref={input}
        id={SEARCH_ID}
        type="text"
        className="app-search-input"
        aria-label="Search your library, or paste a link"
        placeholder="Search your library, or paste a link"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => change(event.target.value)}
        onPaste={paste}
        onKeyDown={keys}
      />
      {query ? (
        <button type="button" className="icon-btn app-search-clear" aria-label="Clear search" onClick={() => (setSearchQuery(''), input.current?.focus())}>
          <Icon name="close" size={14} />
        </button>
      ) : (
        <kbd className="app-search-key" aria-hidden="true">
          {shortcut('K')}
        </kbd>
      )}
    </form>
  )
}

/** The middle and the end of the bar on Windows: the status pill and the picture share one menu. */
function LinkParts() {
  const menu = useLinkMenu()
  return (
    <>
      <StatusPill menu={menu} />
      <div className="app-bar-end">
        <UpdateIndicator />
        <Activity />
        <LinkButton menu={menu} />
      </div>
    </>
  )
}

/** The logo goes Home; with downloads only there is no Home, so it goes to the link field. */
function Brand({full}: {full: boolean}) {
  const home = () => {
    if (full) return navigate('Home')
    navigate('Downloads')
    requestAnimationFrame(focusCapture)
  }
  return (
    <button type="button" className="app-brand" aria-label={full ? 'Keepfin, go to Home' : 'Keepfin, add a link'} onClick={home}>
      <img src="./brand/emblem.png" alt="" draggable={false} className="brand-emblem" />
      <img src="./brand/wordmark.png" alt="" draggable={false} className="wordmark wordmark-plain" />
      <img src="./brand/wordmark-light.png" alt="" draggable={false} className="wordmark wordmark-light" />
    </button>
  )
}

function RailButton() {
  const mode = useRailMode()
  const open = mode !== 'collapsed'
  const words = mode === 'drawer' ? 'Close sidebar' : open ? 'Collapse sidebar' : 'Expand sidebar'
  return <IconButton icon="sidebar" className="rail-toggle" label={words} title={`${words} (${shortcut('B')})`} aria-expanded={open} onClick={toggleRail} />
}

function HistoryButtons() {
  const {back, forward} = useHistorySteps()
  return (
    <div className="app-history" role="group" aria-label="Pages you visited">
      <IconButton icon="chevronLeft" label="Back" title={macKeys ? 'Back (⌘[)' : 'Back (Alt+Left)'} disabled={!back} onClick={goBack} />
      <IconButton icon="chevron" label="Forward" title={macKeys ? 'Forward (⌘])' : 'Forward (Alt+Right)'} disabled={!forward} onClick={goForward} />
    </div>
  )
}

/** Which system's window buttons the bar makes room for: none on a web page, none on a Mac in full screen. */
function useWindowButtons() {
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => (serverMode ? undefined : onPush((event) => event.type === 'window' && setFullScreen(event.fullScreen))), [])
  if (!native || serverMode || fullScreen) return undefined
  return macKeys ? 'mac' : 'windows'
}

export function AppBar({search}: {search: boolean}) {
  const buttons = useWindowButtons()
  return (
    <header className="app-bar" data-window={buttons}>
      <div className="app-bar-start">
        <RailButton />
        <Brand full={search} />
      </div>
      <HistoryButtons />
      {search ? <GlobalSearch /> : <span className="app-bar-fill" />}
      {!serverMode && serverLinkAvailable ? (
        <LinkParts />
      ) : (
        <>
          <span className="status-slot" />
          <div className="app-bar-end">
            {!serverMode && <UpdateIndicator />}
            <Activity />
            {serverMode && <PersonMenu />}
          </div>
        </>
      )}
    </header>
  )
}
