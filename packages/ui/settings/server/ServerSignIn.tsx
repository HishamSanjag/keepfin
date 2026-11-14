// Settings › Downloads › Website sign-in on Keepfin Server: there is no browser window to sign in with, so the owner gives the server a cookies file.
import {useRef, useState} from 'react'
import {applySnapshot, act, updateSettings, useMeta} from '../../store'
import {api} from '../../server'
import {Button, InlineAlert} from '../../ui/controls'
import {Group, SettingCard} from '../../ui/SettingCard'

export function ServerSignIn() {
  const {settings, hasCookieFile} = useMeta()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{tone: 'error' | 'info'; text: string}>()

  async function choose(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setMessage(undefined)
    try {
      const {result} = await api.cookies(await file.text())
      if (result && typeof result === 'object' && Array.isArray((result as {jobs?: unknown}).jobs)) applySnapshot(result as Parameters<typeof applySnapshot>[0])
      if (settings.cookies.mode !== 'file') await updateSettings({cookies: {mode: 'file'}})
      setMessage({tone: 'info', text: 'The cookies file is saved. Downloads use it when a site asks for a sign-in.'})
    } catch (error) {
      setMessage({tone: 'error', text: error instanceof Error ? error.message : String(error)})
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <Group
      id="signin"
      cards
      title="Website sign-in"
      description="Some sites only give you media while you are signed in. Export a cookies file from a browser where you are signed in and give it to the server."
    >
      <SettingCard
        icon="key"
        title="Sign in to sites with a cookies file"
        description={hasCookieFile ? 'A cookies file is saved on the server. Choose a new one to replace it.' : 'Choose a cookies.txt file (Netscape format) from this device.'}
        control={
          <div className="inline-form">
            <Button icon="key" loading={busy} onClick={() => input.current?.click()}>
              {hasCookieFile ? 'Replace file…' : 'Choose file…'}
            </Button>
            {hasCookieFile && (
              <Button variant="ghost" disabled={busy} onClick={() => void act('clearCookies')}>
                Remove
              </Button>
            )}
            <input ref={input} type="file" accept=".txt,text/plain" hidden aria-label="Cookies file" onChange={(event) => void choose(event.target.files?.[0])} />
          </div>
        }
      />
      {message && <InlineAlert tone={message.tone}>{message.text}</InlineAlert>}
    </Group>
  )
}
