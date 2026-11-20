import {useEffect, useState, type FormEvent} from 'react'
import '../../styles/server.css'
import {messageOf} from '../../bridge'
import {Field} from '../../library/Field'
import {Button, InlineAlert, Spinner} from '../../ui/controls'
import {getDevices} from '../devices/devicesApi'
import {connectToServer, useServerLink} from '../../serverLink'
import {checkAddress} from './serverWords'

/** The sign-in form: for a first connection, and (prefilled) to sign in again after the server signed this PC out. */
export function ConnectForm({url = '', person = '', again = false}: {url?: string; person?: string; again?: boolean}) {
  const [address, setAddress] = useState(url)
  const [name, setName] = useState(person)
  const [password, setPassword] = useState('')
  const [device, setDevice] = useState('Windows PC')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const {joining} = useServerLink()

  // this PC's own name from the engine, when it has one
  useEffect(() => {
    getDevices()
      .then((state) => state.thisDevice?.name && setDevice(state.thisDevice.name))
      .catch(() => undefined)
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const checked = checkAddress(address)
    if (checked.error) return setError(checked.error)
    setBusy(true)
    setError('')
    try {
      await connectToServer({url: checked.url, person: name.trim(), password, deviceName: device.trim() || 'Windows PC'})
      setPassword('')
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setBusy(false)
    }
  }

  if (joining)
    return (
      <p role="status" className="muted server-joining">
        <Spinner /> Bringing your library from the server…
      </p>
    )

  return (
    <form className="server-form" onSubmit={(event) => void submit(event)} aria-label={again ? 'Sign in to the server again' : 'Connect to a server'}>
      <Field label="Server address" htmlFor="srv-address">
        <input id="srv-address" className="input" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="http://192.168.1.10:8420" value={address} onChange={(event) => setAddress(event.target.value)} />
      </Field>
      <p className="muted small">Use https://, a home-network address or a Tailscale address. Keepfin sends your password only to those.</p>
      <Field label="Your name" htmlFor="srv-person">
        <input id="srv-person" className="input" type="text" autoComplete="username" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Password" htmlFor="srv-password">
        <input id="srv-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Field label="This PC’s name" htmlFor="srv-device" help="How this PC is listed on the server.">
        <input id="srv-device" className="input" type="text" value={device} onChange={(event) => setDevice(event.target.value)} />
      </Field>
      {error && <InlineAlert>{error}</InlineAlert>}
      <div>
        <Button type="submit" variant="primary" loading={busy} disabled={!address.trim() || !name.trim() || !password}>
          {busy ? 'Connecting…' : again ? 'Sign in' : 'Connect'}
        </Button>
      </div>
    </form>
  )
}
