import {words} from '../../platformWords'
import {useEffect, useState} from 'react'
import type {ServerPauseInfo} from '../../../shared/serverMode'
import {leaveDialog, pauseDialog, removedDialog, type DialogWords} from '../../../shared/core/places'
import {messageOf} from '../../bridge'
import {formatBytes} from '../../format'
import {leaveServer, pauseInfo, pauseServer} from '../../serverLink'
import {Button, InlineAlert, Spinner} from '../../ui/controls'
import {Dialog} from '../../ui/Dialog'

const DEVICE = words.thisPc

/** One question with the words the shared core decided; `run` does the chosen thing and the dialog closes when it is done. */
function Question({title, labelledBy, words, danger, onClose, actions}: {title: string; labelledBy: string; words: DialogWords | undefined; danger?: boolean; onClose: () => void; actions: {label: string; primary?: boolean; run: () => Promise<unknown>}[]}) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function go(label: string, run: () => Promise<unknown>) {
    setBusy(label)
    setError('')
    try {
      await run()
      onClose()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy('')
    }
  }
  return (
    <Dialog
      title={title}
      labelledBy={labelledBy}
      onClose={onClose}
      footer={
        <div className="devices-dialog-actions">
          {words?.cancel && (
            <Button onClick={onClose} disabled={!!busy}>
              {words.cancel}
            </Button>
          )}
          {actions.map((action) => (
            <Button key={action.label} variant={action.primary ? (danger ? 'danger' : 'primary') : undefined} loading={busy === action.label} disabled={!words || (!!busy && busy !== action.label)} onClick={() => void go(action.label, action.run)}>
              {action.label}
            </Button>
          ))}
        </div>
      }
    >
      {words ? <p>{words.message}</p> : <Spinner />}
      {error && <InlineAlert>{error}</InlineAlert>}
    </Dialog>
  )
}

const useInfo = () => {
  const [info, setInfo] = useState<ServerPauseInfo>()
  useEffect(() => void pauseInfo().then(setInfo).catch(() => setInfo({onlyOnServer: 0, onlyOnServerBytes: 0, held: 0})), [])
  return info
}

/** "Pause using the server": the sign-in stays. With files only the server holds it asks whether to get them first. */
export function PauseDialog({onClose}: {onClose: () => void}) {
  const info = useInfo()
  const words = info && pauseDialog(info.onlyOnServer, formatBytes(info.onlyOnServerBytes), DEVICE)
  const actions = words
    ? [
        {label: words.primary, primary: true, run: () => pauseServer(info!.onlyOnServer > 0)},
        ...(words.secondary ? [{label: words.secondary, run: () => pauseServer(false)}] : []),
      ]
    : []
  return <Question title="Pause using the server?" labelledBy="server-pause-title" words={words} onClose={onClose} actions={actions} />
}

/** "Leave the server": this PC keeps what it holds; the server's library is untouched. */
export function LeaveDialog({onClose}: {onClose: () => void}) {
  const info = useInfo()
  const words = info && leaveDialog(info.held, info.onlyOnServer, DEVICE)
  return <Question title="Leave the server?" labelledBy="server-leave-title" danger words={words} onClose={onClose} actions={words ? [{label: words.primary, primary: true, run: leaveServer}] : []} />
}

/** After being removed from the server: nothing was deleted; Forget the server is the one way on. */
export function RemovedDialog({onClose}: {onClose: () => void}) {
  const words = removedDialog(DEVICE)
  return <Question title="Removed from the server" labelledBy="server-removed-title" words={words} onClose={onClose} actions={[{label: words.primary, primary: true, run: leaveServer}]} />
}
