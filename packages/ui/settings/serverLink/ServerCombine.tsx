import {words} from '../../platformWords'
import {useState} from 'react'
import {messageOf} from '../../bridge'
import {SERVER_COMBINE_ID, serverCombineOps} from '../../serverLink'
import {Button, InlineAlert, ProgressBar} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {CombineStep} from '../devices/CombineDialogs'
import {RUNNING, combineLine, forDevice, percentOf} from '../devices/combineLogic'
import {broadcastCombine, useCombine} from '../devices/useCombine'

const target = {deviceId: SERVER_COMBINE_ID, name: 'Keepfin Server', server: true, ops: serverCombineOps}

/** This PC holds a library the server does not: the Combine review (the device Combine, with the server as the other library), then its progress. */
export function CombineWithServer() {
  const {state} = useCombine()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mine = forDevice(state, SERVER_COMBINE_ID)
  const phase = mine?.phase
  const working = !!mine && !!phase && (RUNNING.has(phase) || phase === 'paused' || phase === 'failed')

  async function cancel() {
    setBusy(true)
    setError('')
    try {
      broadcastCombine(await serverCombineOps.cancel())
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {working ? (
        <div role="group" aria-label="Combining with the server" data-phase={phase}>
          <p className="small" aria-live="polite">
            {combineLine(mine)}
          </p>
          {phase !== 'failed' && <ProgressBar value={percentOf(mine) ?? 0} mode={percentOf(mine) === null && phase !== 'paused' ? 'indeterminate' : 'determinate'} label="Combining with the server" />}
          <div className="server-actions">
            <Button variant="ghost" loading={busy} onClick={() => void cancel()}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="server-actions">
          <Button variant="primary" onClick={() => setOpen(true)}>
            Review and combine
          </Button>
        </div>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
      {open && <CombineStep device={target} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Settings › Server while the combine is still to do (the Connect window was closed before it). */
export function ServerCombine() {
  return (
    <Group id="server" title="Combine with the server" description={`${words.ThisPc} and your server each have a library. Combine them into one to start using the server. Your files stay where they are and nothing is deleted.`}>
      <CombineWithServer />
    </Group>
  )
}
