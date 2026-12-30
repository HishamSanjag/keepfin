import {words} from '../../platformWords'
import {useState} from 'react'
import '../../styles/server.css'
import {messageOf} from '../../bridge'
import {removedDialog} from '../../../shared/core/places'
import {leaveServer, resumeServer, serverLinkAvailable, useServerLink} from '../../serverLink'
import {Button, InlineAlert, Spinner} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {openConnect} from './ConnectWindow'
import {ServerCombine} from './ServerCombine'
import {ServerConnected} from './ServerConnected'
import {LeaveDialog} from './ConnectionDialogs'

const intro = `Use a Keepfin Server as the main home of your library. ${words.ThisPc} keeps a full copy and keeps working when the server is off.`

/** Forget a server this PC was removed from: its library is this PC's own and nothing is deleted. */
function Removed() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function forget() {
    setBusy(true)
    try {
      await leaveServer()
    } catch (caught) {
      setError(messageOf(caught))
      setBusy(false)
    }
  }
  return (
    <Group id="server" title="Removed from the server">
      <p>{removedDialog(words.thisPc).message}</p>
      {error && <InlineAlert>{error}</InlineAlert>}
      <div className="server-actions">
        <Button loading={busy} onClick={() => void forget()}>
          {removedDialog(words.thisPc).primary}
        </Button>
      </div>
    </Group>
  )
}

/** Paused: the sign-in and the library are kept; this PC works on its own until it starts using the server again. */
function Paused() {
  const [busy, setBusy] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')
  async function resume() {
    setBusy(true)
    try {
      await resumeServer()
    } catch (caught) {
      setError(messageOf(caught))
      setBusy(false)
    }
  }
  return (
    <Group id="server" title="Paused" description={`Paused. ${words.ThisPc} works on its own until you start using the server again.`}>
      {error && <InlineAlert>{error}</InlineAlert>}
      <div className="server-actions">
        <Button variant="primary" loading={busy} onClick={() => void resume()}>
          Start using the server again
        </Button>
        <Button variant="ghost" onClick={() => setLeaving(true)}>
          Leave the server
        </Button>
      </div>
      {leaving && <LeaveDialog onClose={() => setLeaving(false)} />}
    </Group>
  )
}

/** Settings › Server (Windows app): connect to a Keepfin Server, see how it is going, stop using it. */
export function ServerSettings() {
  const {state, joining} = useServerLink()
  if (!serverLinkAvailable) return <InlineAlert tone="info">Connecting to a Keepfin Server is available in the Keepfin desktop app.</InlineAlert>
  if (!state)
    return (
      <p className="muted" role="status">
        <Spinner /> Looking…
      </p>
    )
  const conn = state.connection
  const status = state.status.state

  if (conn && status === 'removed') return <Removed />
  if (conn && status === 'signedOut')
    return (
      <Group id="server" title="Sign in again" description={`${words.ThisPc} was signed out of ${conn.url}. Sign in again to keep your library in step.`}>
        <div className="server-actions">
          <Button variant="primary" onClick={() => openConnect({url: conn.url, person: conn.personName, again: true})}>
            Sign in again
          </Button>
        </div>
      </Group>
    )
  if (conn && status === 'paused') return <Paused />
  if (conn && state.needsCombine && !joining) return <ServerCombine />
  if (conn && !joining) return <ServerConnected state={state} />
  return (
    <Group id="server" title="Connect to a server" description={intro}>
      {joining ? (
        <p role="status" className="muted server-joining">
          <Spinner /> Bringing your library from the server…
        </p>
      ) : (
        <div className="server-actions">
          <Button variant="primary" onClick={() => openConnect()}>
            Connect to a server
          </Button>
        </div>
      )}
    </Group>
  )
}
