import {filesPlace} from '../../platformWords'
import {useCallback, useEffect, useState} from 'react'
import {freeUpButton, freeUpConfirm, freeUpDone, freeUpNothing} from '../../../shared/core/places'
import type {FreeUpResult} from '../../../shared/serverMode'
import {messageOf, native, serverMode} from '../../bridge'
import {freeUpSpace, useServerLink} from '../../serverLink'
import {Button, InlineAlert} from '../../ui/controls'
import {Dialog} from '../../ui/Dialog'
import {SettingCard} from '../../ui/SettingCard'

const DEVICE = filesPlace

/** Free up space on this PC: shows first how much it frees (files another place is confirmed to hold, minus the ones you keep), then removes them after a confirm. */
export function FreeUpCard() {
  const {state} = useServerLink()
  const [preview, setPreview] = useState<FreeUpResult>()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const hasServer = !!state?.connection
  const look = useCallback(() => {
    freeUpSpace(true)
      .then(setPreview)
      .catch(() => setPreview(undefined))
  }, [])
  useEffect(look, [look, hasServer])
  if (!native || serverMode) return null

  async function run() {
    setBusy(true)
    setError('')
    try {
      const result = await freeUpSpace(false)
      setDone(freeUpDone(result.bytes, result.files))
      setAsking(false)
      look()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }
  const nothing = preview !== undefined && preview.files === 0
  return (
    <>
      <SettingCard
        anchor="free-up"
        icon="trash"
        title={freeUpButton(DEVICE)}
        description={done || (preview ? (nothing ? freeUpNothing() : freeUpConfirm(preview.bytes, hasServer)) : 'Checking which files another place holds…')}
        control={
          !nothing && (
            <Button disabled={!preview || busy} onClick={() => setAsking(true)}>
              {freeUpButton(DEVICE)}
            </Button>
          )
        }
      />
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {asking && preview && (
        <Dialog
          title={`${freeUpButton(DEVICE)}?`}
          labelledBy="free-up-title"
          onClose={() => setAsking(false)}
          footer={
            <div className="devices-dialog-actions">
              <Button onClick={() => setAsking(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} onClick={() => void run()}>
                {freeUpButton(DEVICE)}
              </Button>
            </div>
          }
        >
          <p>{freeUpConfirm(preview.bytes, hasServer)}</p>
        </Dialog>
      )}
    </>
  )
}
