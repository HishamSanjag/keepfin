// Settings › Downloads › Website sign-in on Keepfin Server: there is no browser window to sign in with, so each person gives the server
// their own cookies file. What is kept is theirs alone; the page only ever learns which sites are signed in.
import {useEffect, useRef, useState} from 'react'
import type {SignInState} from '../../../shared/contracts'
import {request, messageOf} from '../../bridge'
import {api, isOwner, useMe} from '../../server'
import {Badge, Button, InlineAlert, Switch} from '../../ui/controls'
import {Group, SettingCard} from '../../ui/SettingCard'

type Message = {tone: 'error' | 'info'; text: string}

/** Owners: whether members may use the server's sign-ins when they have none of their own for a site. */
function SharedSignIns({onChanged}: {onChanged: () => void}) {
  const [on, setOn] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    api
      .signInPolicy()
      .then((policy) => setOn(policy.membersMayUseServer))
      .catch((failure) => setError(messageOf(failure)))
  }, [])

  async function change(next: boolean) {
    setBusy(true)
    setError('')
    try {
      setOn((await api.setSignInPolicy(next)).membersMayUseServer)
      onChanged()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <SettingCard
        icon="people"
        title="Members may use the server's sign-ins"
        description="When a member has no sign-in of their own for a site, downloads use yours. They never see or copy your cookies; they only see that a site is covered."
        control={<Switch label="Members may use the server's sign-ins" checked={!!on} disabled={on === undefined || busy} onChange={(value) => void change(value)} />}
      />
      {error && <InlineAlert>{error}</InlineAlert>}
    </>
  )
}

export function ServerSignIn() {
  const me = useMe()
  const input = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<SignInState>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message>()

  const load = () =>
    request<SignInState>({op: 'signInState'})
      .then(setState)
      .catch((failure) => setMessage({tone: 'error', text: messageOf(failure)}))
  useEffect(() => {
    void load()
  }, [])

  async function work(job: () => Promise<void>) {
    setBusy(true)
    setMessage(undefined)
    try {
      await job()
      await load()
    } catch (failure) {
      setMessage({tone: 'error', text: messageOf(failure)})
    } finally {
      setBusy(false)
    }
  }

  const choose = (file: File | undefined) =>
    file &&
    work(async () => {
      await api.cookies(await file.text())
      setMessage({tone: 'info', text: 'Your cookies file is saved. Downloads you start use it when a site asks for a sign-in.'})
    }).finally(() => {
      if (input.current) input.current.value = ''
    })

  const signedIn = state?.sites.filter((site) => site.signedIn) ?? []
  const covered = state?.sites.filter((site) => site.viaServer) ?? []

  return (
    <Group
      id="signin"
      cards
      title="Website sign-in"
      description="Some sites only give you media while you are signed in. Export a cookies file from a browser where you are signed in and give it to the server. It is kept for you alone, and only your own downloads use it."
    >
      <SettingCard
        icon="key"
        title="Your sign-ins"
        description={signedIn.length ? 'Choose a new cookies file to replace them.' : 'Choose a cookies.txt file (Netscape format) from this device.'}
        control={
          <div className="inline-form">
            <Button icon="key" loading={busy} onClick={() => input.current?.click()}>
              {signedIn.length ? 'Replace file…' : 'Choose file…'}
            </Button>
            {signedIn.length > 0 && (
              <Button variant="ghost" disabled={busy} onClick={() => void work(async () => void (await request({op: 'clearCookies'})))}>
                Remove all
              </Button>
            )}
            <input ref={input} type="file" accept=".txt,text/plain" hidden aria-label="Cookies file" onChange={(event) => void choose(event.target.files?.[0])} />
          </div>
        }
      />
      {signedIn.map((site) => (
        <SettingCard
          key={site.key}
          icon="key"
          title={
            <>
              {site.name} <Badge tone="accent">Signed in</Badge>
            </>
          }
          control={
            <Button size="sm" disabled={busy} onClick={() => void work(async () => void (await request({op: 'signInRemove', site: site.key})))}>
              Remove
            </Button>
          }
        />
      ))}
      {covered.length > 0 && (
        <SettingCard icon="key" title="Covered by the server" description={`${covered.map((site) => site.name).join(', ')}: you have no sign-in of your own, so downloads use the server's.`} />
      )}
      {isOwner(me) && <SharedSignIns onChanged={() => void load()} />}
      {message && <InlineAlert tone={message.tone}>{message.text}</InlineAlert>}
    </Group>
  )
}
