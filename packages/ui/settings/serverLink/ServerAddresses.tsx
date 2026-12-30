import {words} from '../../platformWords'
import {useState, type FormEvent} from 'react'
import {messageOf} from '../../bridge'
import {Field} from '../../library/Field'
import {addServerAddress, removeServerAddress} from '../../serverLink'
import {Button, InlineAlert} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {checkAddress} from './serverWords'

/** The addresses this PC knows for the server: the one in use is marked; a new one is checked against the server before it is kept. */
export function ServerAddresses({addresses, using}: {addresses: string[]; using: string}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key)
    setError('')
    try {
      await work()
      return true
    } catch (caught) {
      setError(messageOf(caught))
      return false
    } finally {
      setBusy('')
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    const checked = checkAddress(text)
    const url = checked.url
    if (!url) return setError(checked.error ?? '')
    if (await run('add', () => addServerAddress(url))) setText('')
  }

  return (
    <Group id="server-addresses" title="Addresses" description={`Add your Tailscale address or name to reach the server away from home. ${words.ThisPc} uses whichever answers first.`}>
      <ul className="server-addresses" aria-label="Server addresses">
        {addresses.map((address) => (
          <li key={address}>
            <code>{address}</code>
            {address === using && <span className="server-using">In use now</span>}
            {addresses.length > 1 && (
              <Button variant="ghost" loading={busy === address} aria-label={`Remove ${address}`} onClick={() => void run(address, () => removeServerAddress(address))}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <form className="server-form" onSubmit={(event) => void add(event)} aria-label="Add an address">
        <Field label="Add address" htmlFor="srv-add-address">
          <input id="srv-add-address" className="input" type="text" inputMode="url" autoComplete="off" spellCheck={false} placeholder="Tailscale address or name, like my-server.tail1234.ts.net:8420" value={text} onChange={(event) => setText(event.target.value)} />
        </Field>
        {error && <InlineAlert>{error}</InlineAlert>}
        <div className="server-actions">
          <Button type="submit" loading={busy === 'add'} disabled={!text.trim()}>
            Add address
          </Button>
        </div>
      </form>
    </Group>
  )
}
