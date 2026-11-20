import {useState} from 'react'
import '../../styles/server.css'
import {messageOf} from '../../bridge'
import {leaveServer, serverLinkAvailable, useServerLink} from '../../serverLink'
import {Button, InlineAlert, Spinner} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {ConnectForm} from './ConnectForm'
import {ServerCombine} from './ServerCombine'
import {ServerConnected} from './ServerConnected'

const intro = 'Use a Keepfin Server as the main home of your library. This PC keeps a full copy and keeps working when the server is off.'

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
      <p>This PC was removed from the server. Its library is now this PC’s own; nothing was deleted.</p>
      {error && <InlineAlert>{error}</InlineAlert>}
      <div className="server-actions">
        <Button loading={busy} onClick={() => void forget()}>
          Forget the server
        </Button>
      </div>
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
      <Group id="server" title="Sign in to the server again" description={`This PC was signed out of ${conn.url}. Sign in again to keep your library in step.`}>
        <ConnectForm url={conn.url} person={conn.personName} again />
      </Group>
    )
  if (conn && state.needsCombine && !joining) return <ServerCombine />
  if (conn && !joining) return <ServerConnected state={state} />
  return (
    <Group id="server" title="Connect to a server" description={intro}>
      <ConnectForm />
    </Group>
  )
}
