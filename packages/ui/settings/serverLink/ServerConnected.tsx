import {words} from '../../platformWords'
import {useState} from 'react'
import type {ServerModeState} from '../../../shared/serverMode'
import {messageOf} from '../../bridge'
import {plural} from '../../format'
import {syncServerNow} from '../../serverLink'
import {Button, InlineAlert} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {ServerAddresses} from './ServerAddresses'
import {ServerKeep} from './ServerKeep'
import {LeaveDialog, PauseDialog} from './ConnectionDialogs'
import {lastSynced, stateLine} from './serverWords'

/** Connected, syncing or offline: who and where, how it is going, Sync now, and Pause or Leave the server (after a question). */
export function ServerConnected({state}: {state: ServerModeState}) {
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<'pause' | 'leave'>()
  const [error, setError] = useState('')
  const syncing = state.status.state === 'syncing'
  const conn = state.connection!

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Group id="server" title="Your server" description={`${words.ThisPc} keeps a full copy of your library and keeps working when the server is off.`}>
        <dl className="server-facts">
          <div>
            <dt>Server address</dt>
            <dd>{conn.url}</dd>
          </div>
          <div>
            <dt>Signed in as</dt>
            <dd>{conn.personName ?? 'You'}</dd>
          </div>
          <div>
            <dt>Last synced</dt>
            <dd>{lastSynced(state)}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd role="status" data-state={state.status.state}>
              {stateLine(state)}
            </dd>
          </div>
        </dl>
        {state.status.note && <p className="muted small">{state.status.note}</p>}
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="server-actions">
          <Button icon="refresh" loading={busy || syncing} disabled={syncing} onClick={() => void run(syncServerNow)}>
            Sync now
          </Button>
          <Button variant="ghost" onClick={() => setAsking('pause')}>
            Pause using the server
          </Button>
          <Button variant="ghost" onClick={() => setAsking('leave')}>
            Leave the server
          </Button>
        </div>
      </Group>
      <ServerAddresses addresses={conn.addresses} using={conn.url} />
      <ServerKeep keep={state.keep} />
      {state.notOnServer.length > 0 && (
        <Group id="server-not-there" title={`${plural(state.notOnServer.length, 'item')} ${state.notOnServer.length === 1 ? 'is' : 'are'} only on ${words.thisPc}`}>
          <ul className="server-only" aria-label={`Only on ${words.thisPc}`}>
            {state.notOnServer.map((entry) => (
              <li key={entry.item}>
                <strong>{entry.item}</strong>
                <span className="muted small">{entry.message}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}
      {asking === 'pause' && <PauseDialog onClose={() => setAsking(undefined)} />}
      {asking === 'leave' && <LeaveDialog onClose={() => setAsking(undefined)} />}
    </>
  )
}
