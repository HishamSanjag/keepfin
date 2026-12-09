// Home's Get started card on the server: the first things to do, each ticked off when it really happens (a download in the
// library, a phone or PC signed in, a second person). It hides once everything is done or when the person hides it.
import {useEffect, useState, useSyncExternalStore} from 'react'
import '../styles/welcome.css'
import {serverMode} from '../bridge'
import {useLibrary} from '../library/libStore'
import {navigate} from '../nav'
import {api, getMe, useMe} from '../server'
import {Button} from '../ui/controls'
import {Dialog} from '../ui/Dialog'
import {Icon} from '../ui/Icon'
import {SERVER_GUIDE} from './welcomeState'

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/
const hiddenKey = (personId: string) => `keepfin-get-started-hidden-${personId}`

// hidden per person on this browser; Setup guide shows it again
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
function readHidden(personId: string) {
  try {
    return localStorage.getItem(hiddenKey(personId)) === '1'
  } catch {
    return false
  }
}
function setHidden(personId: string, hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(hiddenKey(personId), '1')
    else localStorage.removeItem(hiddenKey(personId))
  } catch {
    // private window: the card stays for this visit only
  }
  emit()
}
export function showGetStarted() {
  const id = getMe()?.id
  if (id) setHidden(id, false)
}
const useHidden = (personId: string) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => readHidden(personId),
  )

/** What the server knows about this person: a signed-in phone or PC, and (owners) how many people there are. */
function useProgress(owner: boolean) {
  const [device, setDevice] = useState(false)
  const [people, setPeople] = useState(1)
  useEffect(() => {
    let alive = true
    const look = () => {
      void api
        .sessions()
        .then(({sessions}) => alive && setDevice(sessions.some((session) => session.kind === 'device')))
        .catch(() => {})
      if (owner)
        void api
          .people()
          .then(({people}) => alive && setPeople(people.length))
          .catch(() => {})
    }
    look()
    // coming back to the tab after connecting a phone ticks it off
    window.addEventListener('focus', look)
    return () => {
      alive = false
      window.removeEventListener('focus', look)
    }
  }, [owner])
  return {device, people}
}

type Task = {id: string; title: string; hint: string; done: boolean; action?: React.ReactNode}

export function GetStarted() {
  const me = useMe()
  if (!serverMode || !me) return null
  return <Card personId={me.id} owner={me.role === 'owner'} />
}

function Card({personId, owner}: {personId: string; owner: boolean}) {
  const hidden = useHidden(personId)
  const library = useLibrary()
  const {device, people} = useProgress(owner && !hidden)
  const [connect, setConnect] = useState(false)
  if (hidden || !library.loaded) return null
  const tasks: Task[] = [
    {id: 'first', title: 'Download your first video or song', hint: 'Paste a link in the search bar at the top.', done: library.snapshot.items.length > 0},
    {
      id: 'connect',
      title: 'Connect your phone or PC',
      hint: 'In the Keepfin app: Settings › Server › Connect to a server.',
      done: device,
      action: (
        <Button size="sm" onClick={() => setConnect(true)}>
          How
        </Button>
      ),
    },
    ...(owner
      ? [
          {
            id: 'people',
            title: 'Add the people in your home',
            hint: 'Each person gets their own library and history.',
            done: people > 1,
            action: (
              <Button size="sm" onClick={() => navigate('Settings', 'people')}>
                Add
              </Button>
            ),
          },
        ]
      : []),
  ]
  const finished = tasks.filter((task) => task.done).length
  if (finished === tasks.length) return null
  return (
    <section className="get-started" aria-labelledby="get-started-title">
      <header>
        <span className="get-started-ring" style={{['--done' as string]: `${(finished / tasks.length) * 100}%`}} role="img" aria-label={`${finished} of ${tasks.length} done`}>
          <span>
            {finished}/{tasks.length}
          </span>
        </span>
        <h2 id="get-started-title">Get started</h2>
        <Button size="sm" variant="ghost" onClick={() => setHidden(personId, true)}>
          Hide
        </Button>
      </header>
      <ul>
        {tasks.map((task) => (
          <li key={task.id} className={task.done ? 'is-done' : undefined}>
            <span className="get-started-tick" aria-hidden="true">
              {task.done && <Icon name="check" size={14} />}
            </span>
            <span className="get-started-text">
              <strong>
                {task.title}
                {task.done && <span className="sr-only"> (done)</span>}
              </strong>
              {!task.done && <span className="muted">{task.hint}</span>}
            </span>
            {!task.done && task.action}
          </li>
        ))}
      </ul>
      {connect && <ConnectDialog onClose={() => setConnect(false)} />}
    </section>
  )
}

/** How a phone or PC joins: Connect to a server finds this one on the same Wi-Fi, or takes the address; Tailscale for away from home. */
function ConnectDialog({onClose}: {onClose: () => void}) {
  const local = LOCAL.test(location.hostname)
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void navigator.clipboard
      ?.writeText(location.origin)
      .then(() => setCopied(true))
      .catch(() => {})
  return (
    <Dialog
      className="connect-dialog"
      title="Connect your phone or PC"
      onClose={onClose}
      footer={
        <Button variant="primary" autoFocus onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="connect-art" aria-hidden="true">
        <div className="connect-phone">
          <span>Settings › Server</span>
          <span className="muted">Connect to a server</span>
          <span className="connect-found">
            <Icon name="server" size={16} />
            <strong>Keepfin Server</strong>
          </span>
          <span className="muted">Sign in as you</span>
        </div>
      </div>
      <ol className="start-steps">
        <li>
          <span className="start-number">1</span>
          <span>Install Keepfin on the phone or PC.</span>
        </li>
        <li>
          <span className="start-number">2</span>
          <span>
            Open <strong>Settings › Server › Connect to a server</strong>. This server shows up by itself when the device is on the same Wi-Fi.
          </span>
        </li>
        <li>
          <span className="start-number">3</span>
          <span>Sign in with your own name and password.</span>
        </li>
      </ol>
      {!local && (
        <div className="welcome-place">
          <span className="muted">Not listed? Type this address instead:</span>
          <span className="connect-address">
            <span className="welcome-place-path">{location.origin}</span>
            <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </span>
        </div>
      )}
      <p className="muted">
        Away from home? Install Tailscale on the server and on the phone or PC, then add the server's Tailscale name in Settings › Server › Addresses.{' '}
        <a href={SERVER_GUIDE} target="_blank" rel="noopener noreferrer">
          Read how
        </a>
      </p>
    </Dialog>
  )
}
