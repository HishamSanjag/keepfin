// The phone layout of the web page (like the Android app): large title with the bell and the person's initial on top, tabs below.
import {useEffect, useRef, type ReactNode} from 'react'
import {serverMode} from '../bridge'
import {roleLabel, signOut, switchPerson, useMe} from '../server'
import {PersonAvatar} from './PersonAvatar'
import {getLibFilter, getLibView, onLibFilter, onLibView, setLibView} from '../library/libNav'
import {canGoBack, goBack} from '../history'
import {getNav, navigate, onNav, openSettingsList, useNav, type Tab} from '../nav'
import {useAggregate} from '../store'
import {Icon} from '../ui/Icon'
import {Activity} from './Activity'
import {actionsSlot, pageSlot} from './phoneBar'
import {closeSheet, openSheet, useSheet} from './sheetState'

const tabs: {tab: Tab; icon: string}[] = [
  {tab: 'Home', icon: 'home'},
  {tab: 'Search', icon: 'search'},
  {tab: 'Library', icon: 'library'},
  {tab: 'Downloads', icon: 'download'},
]

/** Browser back and the phone's back gesture step through the pages Keepfin shows, like the in-app back button. */
export function usePhoneHistory() {
  useEffect(() => {
    // the web page keeps every page in the browser's history already (history.ts)
    if (serverMode) return
    let key = ''
    let popping = false
    const pageKey = () => JSON.stringify([getNav().tab, getNav().group, getNav().listing, getLibView(), getLibFilter()])
    key = pageKey()
    const changed = () => {
      const next = pageKey()
      if (popping || next === key) return
      key = next
      history.pushState({keepfin: true}, '')
    }
    const pop = () => {
      if (!canGoBack()) return
      popping = true
      goBack()
      queueMicrotask(() => {
        key = pageKey()
        popping = false
      })
    }
    const stops = [onNav(changed), onLibView(changed), onLibFilter(changed)]
    window.addEventListener('popstate', pop)
    return () => {
      stops.forEach((stop) => stop())
      window.removeEventListener('popstate', pop)
    }
  }, [])
}

export function PhoneTabBar({library}: {library: boolean}) {
  const {tab} = useNav()
  const {active} = useAggregate()
  return (
    <nav className="phone-tabs" aria-label="Main navigation">
      {tabs.filter(({tab: entry}) => library || entry === 'Downloads').map(({tab: entry, icon}) => (
        <button
          key={entry}
          type="button"
          className={`phone-tab${tab === entry ? ' selected' : ''}`}
          aria-current={tab === entry ? 'page' : undefined}
          aria-label={entry === 'Downloads' && active ? `Downloads, ${active} active` : entry}
          onClick={() => {
            // The tab is the root of its section, whatever page of it was open.
            if (entry === 'Library') setLibView({type: 'home'})
            navigate(entry)
          }}
        >
          <span className="phone-tab-pill">
            <Icon name={icon} size={22} />
            {entry === 'Downloads' && active > 0 && <span className="nav-count tabular">{active}</span>}
          </span>
          <span className="phone-tab-label">{entry}</span>
        </button>
      ))}
    </nav>
  )
}

/** The person's initial in a circle; it opens the sheet with Settings, Account and Sign out. */
function PersonButton() {
  const me = useMe()
  return (
    <button type="button" className="phone-person" aria-label={me ? `${me.name}, account menu` : 'Account menu'} aria-haspopup="dialog" onClick={() => openSheet('person')}>
      <PersonAvatar person={me} size={32} />
    </button>
  )
}

export function PhoneTopBar({title}: {title: string}) {
  return (
    <div className="phone-top">
      <span className="phone-top-page" ref={pageSlot} />
      <span className="phone-title" aria-hidden="true">
        {title}
      </span>
      <div className="phone-top-end">
        <span className="phone-top-actions" ref={actionsSlot} />
        <Activity />
        <PersonButton />
      </div>
    </div>
  )
}

/** A sheet from the bottom edge; a tap beside it closes it. */
export function PhoneSheet({open, onClose, label, children}: {open: boolean; onClose: () => void; label: string; children: ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])
  return (
    <dialog ref={dialog} className="dialog phone-sheet" aria-label={label} onClose={onClose} onClick={(event) => event.target === dialog.current && onClose()}>
      <div className="phone-sheet-grip" aria-hidden="true" />
      {children}
    </dialog>
  )
}

/** The person's sheet: who is signed in, Settings, Account, Sign out. */
export function PersonSheet() {
  const open = useSheet() === 'person'
  const me = useMe()
  const go = (action: () => void) => () => {
    closeSheet()
    action()
  }
  return (
    <PhoneSheet open={open} onClose={closeSheet} label="Account">
      <div className="phone-sheet-who">
        <PersonAvatar person={me} size={44} />
        <span className="phone-sheet-name">
          <strong>{me?.name ?? 'Signed in'}</strong>
          <span className="small muted">{me ? roleLabel(me.role) : ''}</span>
        </span>
      </div>
      <button type="button" className="phone-sheet-row" onClick={go(openSettingsList)}>
        <Icon name="gear" size={20} />
        <span>Settings</span>
      </button>
      <button type="button" className="phone-sheet-row" onClick={go(() => navigate('Settings', 'account'))}>
        <Icon name="user" size={20} />
        <span>Account</span>
      </button>
      <button type="button" className="phone-sheet-row" onClick={go(() => void switchPerson())}>
        <Icon name="refresh" size={20} />
        <span>Switch person</span>
      </button>
      <button type="button" className="phone-sheet-row danger" onClick={go(() => void signOut())}>
        <Icon name="close" size={20} />
        <span>Sign out</span>
      </button>
    </PhoneSheet>
  )
}