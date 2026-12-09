// The account button at the end of the header (Windows app): the person's picture with a status dot, always the same size, and a menu
// whose entries come from the shared core (Sync now, Server settings, Pause, Leave, Forget, Sign in again). When something is not normal
// the status pill in the middle of the bar says so and opens the same menu (StatusPill.tsx).
import {useState, type ReactNode} from 'react'
import {relativeTime} from '../format'
import {navigate} from '../nav'
import {resumeServer, syncServerNow, useServerLink} from '../serverLink'
import {openConnect} from '../settings/serverLink/ConnectWindow'
import {LeaveDialog, PauseDialog, RemovedDialog} from '../settings/serverLink/ConnectionDialogs'
import {Icon} from '../ui/Icon'
import {Menu, type MenuItem} from '../ui/Menu'
import {hostOf, linkView, type LinkView} from './linkWords'
import {PersonAvatar} from './PersonAvatar'

type Asking = 'pause' | 'leave' | 'forget' | undefined

/** The link's state, its menu entries and the dialogs they open: one source for the picture's menu and the status pill's. */
export function useLinkMenu(): {view: LinkView; items: MenuItem[]; dialogs: ReactNode} {
  const {state} = useServerLink()
  const [asking, setAsking] = useState<Asking>()
  const view = linkView(state)
  const conn = state?.connection
  const name = conn?.personName ?? 'You'
  const settings: MenuItem = {label: 'Server settings', icon: 'settings', onSelect: () => navigate('Settings', 'server')}
  const pause: MenuItem[] = view.pause ? [{label: `${view.pause}…`, icon: 'pause', onSelect: () => setAsking('pause')}] : []
  const leave: MenuItem[] = view.leave ? [{label: `${view.leave}…`, icon: 'close', tone: 'danger', onSelect: () => setAsking('leave')}] : []
  const who: MenuItem[] = conn ? [{heading: name}, {heading: `Signed in to ${hostOf(conn.url)}`}, 'separator'] : []
  let items: MenuItem[]
  if (view.kind === 'none' || !conn) {
    items = [{heading: view.long, plain: true}, {label: 'Connect to a server', icon: 'devices', onSelect: () => openConnect()}, settings]
  } else if (view.kind === 'signedOut') {
    items = [...who, {heading: view.long, plain: true}, {label: 'Sign in again', icon: 'key', onSelect: () => openConnect({url: conn.url, person: conn.personName, again: true})}, settings, ...pause, ...leave]
  } else if (view.kind === 'removed') {
    items = [...who, {heading: view.long, plain: true}, {label: view.forget ?? 'Forget the server', icon: 'close', tone: 'danger', onSelect: () => setAsking('forget')}, settings]
  } else if (view.kind === 'paused') {
    items = [...who, {heading: view.long, plain: true}, 'separator', {label: 'Start using the server again', icon: 'play', onSelect: () => void resumeServer()}, settings, ...leave]
  } else {
    items = [
      ...who,
      {heading: view.long, plain: true},
      {heading: state?.status.lastSyncAt ? `Synced ${relativeTime(state.status.lastSyncAt)}` : 'Not synced yet', plain: true},
      'separator',
      {label: 'Sync now', icon: 'refresh', disabled: view.kind === 'syncing', onSelect: () => void syncServerNow()},
      settings,
      ...pause,
      ...leave,
    ]
  }
  const close = () => setAsking(undefined)
  const dialogs = (
    <>
      {asking === 'pause' && <PauseDialog onClose={close} />}
      {asking === 'leave' && <LeaveDialog onClose={close} />}
      {asking === 'forget' && <RemovedDialog onClose={close} />}
    </>
  )
  return {view, items, dialogs}
}

export function LinkButton({menu}: {menu: ReturnType<typeof useLinkMenu>}) {
  const {state} = useServerLink()
  const {view, items, dialogs} = menu
  const conn = state?.connection
  const trigger = (
    <span className="link-pic">
      {view.kind === 'none' ? (
        <span className="link-pc">
          <Icon name="computer" size={18} />
        </span>
      ) : (
        <PersonAvatar person={{id: 'me', name: conn?.personName ?? 'You'}} src={conn?.photo} size={30} />
      )}
      <span className={`link-dot link-dot-${view.tone}`} aria-hidden="true" />
    </span>
  )
  return (
    <>
      <Menu label={`${view.short}. Account and status`} items={items} trigger={trigger} triggerClassName="link-trigger" width={280} />
      {dialogs}
    </>
  )
}
