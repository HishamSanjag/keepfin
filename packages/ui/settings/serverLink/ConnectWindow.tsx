// Connecting this PC to a Keepfin Server: one window over the app, in the look of the start pages. Choose the server (found by
// itself, or typed), sign in to it, then decide what happens to this PC's library. Opened from Settings › Server.
import {words} from '../../platformWords'
import {useEffect, useRef, useState, useSyncExternalStore, type FormEvent} from 'react'
import '../../styles/setup.css'
import '../../styles/server.css'
import {messageOf} from '../../bridge'
import {Field} from '../../library/Field'
import {connectToServer, findServers, useServerLink} from '../../serverLink'
import {StepHeading} from '../../setup/FolderStep'
import {Button, InlineAlert, Spinner} from '../../ui/controls'
import {Icon} from '../../ui/Icon'
import type {FoundServer} from '../../../shared/serverMode'
import {getDevices} from '../devices/devicesApi'
import {CombineWithServer} from './ServerCombine'
import {checkAddress} from './serverWords'

type Start = {url?: string; person?: string; again?: boolean}

let opened: Start | undefined
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Opens the window; with a url (and a name) it starts at the sign-in step, as after the server signed this PC out. */
export function openConnect(start: Start = {}) {
  opened = start
  emit()
}
export function closeConnect() {
  opened = undefined
  emit()
}

const ROUTE = {this: 'this computer', lan: 'home network', tailscale: 'Tailscale'} as const
const hostOf = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')

export function ConnectWindow() {
  const start = useSyncExternalStore(subscribe, () => opened)
  return start ? <ConnectFlow start={start} /> : null
}

function ConnectFlow({start}: {start: Start}) {
  const [url, setUrl] = useState(start.url)
  const {state, joining} = useServerLink()
  const combine = !joining && !!state?.connection && !!state.needsCombine
  const view = joining ? 'joining' : combine ? 'combine' : url ? 'signin' : 'pick'
  // the combine step closes the window once the libraries are one
  const combined = useRef(false)
  useEffect(() => {
    if (combine) combined.current = true
    else if (combined.current && state?.connection) closeConnect()
  }, [combine, state?.connection])
  useEffect(() => {
    // Escape in a dialog of its own (the combine review) closes only that dialog
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && view !== 'joining' && !document.querySelector('dialog[open]') && closeConnect()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view])

  return (
    <div className="connect-window" role="dialog" aria-modal="true" aria-label="Connect to a Keepfin Server">
      {view !== 'joining' && (
        <Button variant="ghost" className="connect-close" aria-label="Close" onClick={closeConnect}>
          <Icon name="close" size={18} />
        </Button>
      )}
      <main className="start">
        <section className="start-art">
          <LinkArt server={url ? hostOf(url) : undefined} linked={view === 'joining' || view === 'combine'} />
        </section>
        <div className="start-main" key={view}>
          {view === 'pick' && <PickServer onPick={setUrl} />}
          {view === 'signin' && url && <SignIn url={url} person={start.person} again={start.again} onBack={start.again ? undefined : () => setUrl(undefined)} />}
          {view === 'joining' && (
            <section className="setup-step">
              <p className="start-eyebrow">Connected</p>
              <StepHeading hint={`${words.ThisPc} takes your library from the server, then Keepfin starts again with it.`}>Bringing your library from the server…</StepHeading>
              <Spinner />
            </section>
          )}
          {view === 'combine' && (
            <section className="setup-step">
              <p className="start-eyebrow">Step 3 of 3</p>
              <StepHeading hint={`${words.ThisPc} and your server each have a library. Combine them into one to start using the server. Your files stay where they are and nothing is deleted.`}>
                Combine {words.thisPc}’s library with the server’s
              </StepHeading>
              <CombineWithServer />
            </section>
          )}
        </div>
      </main>
    </div>
  )
}

/** This PC and the server, joined by a line once they are connected. Decorative. */
function LinkArt({server, linked}: {server?: string; linked: boolean}) {
  return (
    <div className="link-art" aria-hidden="true">
      <span className="link-node">
        <Icon name="computer" size={22} />
        {words.ThisPc}
      </span>
      <span className={`link-wire${linked ? ' is-linked' : ''}`} />
      <span className="link-node is-server">
        <Icon name="server" size={22} />
        {server ?? 'Keepfin Server'}
      </span>
    </div>
  )
}

/** Step 1: the servers that answered on this computer, the home network and Tailscale, or an address typed in. */
function PickServer({onPick}: {onPick(url: string): void}) {
  const [found, setFound] = useState<FoundServer[]>()
  const [looking, setLooking] = useState(true)
  const [error, setError] = useState('')
  const [address, setAddress] = useState('')
  const [addressError, setAddressError] = useState('')
  const alive = useRef(true)

  async function look() {
    setLooking(true)
    setError('')
    try {
      const servers = await findServers()
      if (alive.current) setFound(servers)
    } catch (caught) {
      if (alive.current) setError(messageOf(caught))
    } finally {
      if (alive.current) setLooking(false)
    }
  }
  useEffect(() => {
    alive.current = true
    void look()
    return () => {
      alive.current = false
    }
  }, [])

  function typed(event: FormEvent) {
    event.preventDefault()
    const checked = checkAddress(address)
    if (checked.error || !checked.url) return setAddressError(checked.error ?? '')
    onPick(checked.url)
  }

  return (
    <section className="setup-step">
      <p className="start-eyebrow">Step 1 of 3</p>
      <StepHeading hint={`Use it as the main home of your library. ${words.ThisPc} keeps a full copy and keeps working when the server is off.`}>Connect to your Keepfin Server</StepHeading>
      <p className="muted small" role="status">
        {looking ? (
          <>
            <Spinner /> Looking on this computer, your home network and Tailscale…
          </>
        ) : found?.length ? (
          'Found on your networks:'
        ) : (
          'No server answered. Check that it is running, or type its address below.'
        )}
      </p>
      {error && <InlineAlert>{error}</InlineAlert>}
      {!!found?.length && (
        <ul className="connect-servers" aria-label="Servers found">
          {found.map((server) => (
            <li key={server.url}>
              {server.setup ? (
                <div className="connect-server is-new">
                  <ServerLine server={server} />
                  <span className="muted small">Not set up yet: open {server.url} in a browser to create the owner first.</span>
                </div>
              ) : (
                <button type="button" className="connect-server" onClick={() => onPick(server.url)}>
                  <ServerLine server={server} />
                  <span className="connect-go">Sign in ›</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!looking && (
        <div>
          <Button variant="ghost" onClick={() => void look()}>
            Look again
          </Button>
        </div>
      )}
      <form className="connect-typed" onSubmit={typed} aria-label="Type the server's address">
        <Field label="Not listed? Type its address" htmlFor="connect-address" help="https://, a home-network address or a Tailscale address. Keepfin sends your password only to those.">
          <span className="connect-typed-row">
            <input id="connect-address" className="input" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="http://192.168.1.10:8420" value={address} onChange={(event) => (setAddress(event.target.value), setAddressError(''))} />
            <Button type="submit" disabled={!address.trim()}>
              Continue
            </Button>
          </span>
        </Field>
        {addressError && <InlineAlert>{addressError}</InlineAlert>}
      </form>
    </section>
  )
}

function ServerLine({server}: {server: FoundServer}) {
  return (
    <>
      <span className="connect-server-icon">
        <Icon name="server" size={18} />
      </span>
      <span className="connect-server-text">
        <strong>{hostOf(server.url)}</strong>
        <span className="muted small">
          Keepfin Server {server.version} · {ROUTE[server.route]}
        </span>
      </span>
    </>
  )
}

/** Step 2: sign in to the chosen server as yourself; this PC is listed there by its name. */
function SignIn({url, person = '', again = false, onBack}: {url: string; person?: string; again?: boolean; onBack?: () => void}) {
  const [name, setName] = useState(person)
  const [password, setPassword] = useState('')
  const [device, setDevice] = useState(words.mac ? 'Mac' : 'Windows PC')
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // this PC's own name from the engine, when it has one
  useEffect(() => {
    getDevices()
      .then((devices) => devices.thisDevice?.name && setDevice(devices.thisDevice.name))
      .catch(() => undefined)
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await connectToServer({url, person: name.trim(), password, deviceName: device.trim() || (words.mac ? 'Mac' : 'Windows PC')})
      // joining and combining go on in this window; otherwise this PC is connected
      if (!result.joining && !result.needsCombine) closeConnect()
    } catch (caught) {
      setError(messageOf(caught))
      setBusy(false)
    }
  }

  return (
    <section className="setup-step">
      {onBack ? (
        <button type="button" className="connect-link connect-back" onClick={onBack}>
          ‹ Choose another server
        </button>
      ) : (
        <p className="start-eyebrow">Signed out</p>
      )}
      <span className="connect-chosen">
        <span className="connect-server-icon">
          <Icon name="server" size={18} />
        </span>
        <strong>{hostOf(url)}</strong>
      </span>
      <StepHeading hint={again ? `The server signed ${words.thisPc} out. Sign in again to keep your library in step.` : 'With your name and password on this server.'}>{again ? 'Sign in again' : 'Sign in'}</StepHeading>
      <form className="server-form" onSubmit={(event) => void submit(event)} aria-label="Sign in to the server">
        <Field label="Your name" htmlFor="connect-person">
          <input id="connect-person" className="input" type="text" autoComplete="username" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Password" htmlFor="connect-password">
          <input id="connect-password" className="input" type="password" autoComplete="current-password" autoFocus={!!person} value={password} onChange={(event) => setPassword(event.target.value)} />
        </Field>
        {renaming ? (
          <Field label={`${words.ThisPc}’s name`} htmlFor="connect-device" help={`How ${words.thisPc} is listed on the server.`}>
            <input id="connect-device" className="input" type="text" autoFocus value={device} onChange={(event) => setDevice(event.target.value)} />
          </Field>
        ) : (
          <p className="muted small">
            {words.ThisPc} shows on the server as <strong>{device}</strong> ·{' '}
            <button type="button" className="connect-link" onClick={() => setRenaming(true)}>
              Change
            </button>
          </p>
        )}
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="setup-actions connect-actions">
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </div>
      </form>
    </section>
  )
}
