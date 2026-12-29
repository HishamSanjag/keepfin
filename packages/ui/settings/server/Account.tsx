// Settings › Account (everyone on a Keepfin Server): who you are, your password, the devices you are signed in on, and Sign out.
import {useEffect, useState, type FormEvent} from 'react'
import '../../styles/server.css'
import {formatBytes, relativeTime} from '../../format'
import {Field} from '../../library/Field'
import {api, minPasswordLength, roleLabel, signOut, switchPerson, useMe, type ServerSession} from '../../server'
import {openWelcome} from '../../welcome/welcomeState'
import {AccountPhoto} from './AccountPhoto'
import {Badge, Button, InlineAlert} from '../../ui/controls'
import {Group, SettingCard} from '../../ui/SettingCard'
import {storageText} from './personSummary'

const say = (error: unknown) => (error instanceof Error ? error.message : String(error))

function PasswordForm() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)
    if (next.length < minPasswordLength) return setError('Enter a new password.')
    if (next !== again) return setError('The two new passwords are not the same.')
    setBusy(true)
    setError('')
    try {
      await api.changePassword(current, next)
      setCurrent('')
      setNext('')
      setAgain('')
      setDone(true)
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="server-form" onSubmit={(event) => void submit(event)}>
      <Field label="Current password" htmlFor="pw-current">
        <input id="pw-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
      </Field>
      <Field label="New password" htmlFor="pw-new">
        <input id="pw-new" className="input" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />
      </Field>
      <Field label="New password again" htmlFor="pw-again">
        <input id="pw-again" className="input" type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
      </Field>
      {error && <InlineAlert>{error}</InlineAlert>}
      {done && <InlineAlert tone="info">Your password is changed. Your other browsers and the Keepfin app on your devices have to sign in again.</InlineAlert>}
      <div>
        <Button type="submit" variant="primary" loading={busy} disabled={!current || !next || !again}>
          Change password
        </Button>
      </div>
    </form>
  )
}

function Sessions() {
  const [sessions, setSessions] = useState<ServerSession[]>()
  const [error, setError] = useState('')
  const [ending, setEnding] = useState('')

  const load = () =>
    api
      .sessions()
      .then((result) => setSessions(result.sessions))
      .catch((failure) => setError(say(failure)))
  useEffect(() => {
    void load()
  }, [])

  async function end(session: ServerSession) {
    setEnding(session.id)
    setError('')
    try {
      await api.endSession(session.id)
      if (session.current) return void (await signOut())
      await load()
    } catch (failure) {
      setError(say(failure))
    } finally {
      setEnding('')
    }
  }

  return (
    <>
      {error && <InlineAlert>{error}</InlineAlert>}
      {!sessions && !error && <p className="muted">Loading…</p>}
      {sessions?.map((session) => (
        <SettingCard
          key={session.id}
          icon={session.kind === 'device' ? 'devices' : 'globe'}
          title={
            <>
              {session.label || (session.kind === 'device' ? 'Device' : 'Browser')} {session.current && <Badge tone="accent">This browser</Badge>}
            </>
          }
          description={[session.kind === 'device' ? 'Keepfin app' : session.address, session.lastUsed ? `Last used ${relativeTime(session.lastUsed)}` : ''].filter(Boolean).join(' · ')}
          control={
            <Button size="sm" loading={ending === session.id} disabled={!!ending} onClick={() => void end(session)}>
              Sign out
            </Button>
          }
        />
      ))}
      {sessions && sessions.length === 0 && <p className="muted">Nothing is signed in.</p>}
    </>
  )
}

/** What you hold in your own spaces, and your limit when an owner set one. */
function Storage() {
  const [held, setHeld] = useState<{bytes: number; items: number; limit?: number}>()
  useEffect(() => {
    api
      .myStorage()
      .then(setHeld)
      .catch(() => setHeld(undefined))
  }, [])
  if (!held) return null
  const full = held.limit !== undefined && held.bytes >= held.limit
  return (
    <SettingCard
      icon="folder"
      title="Your storage"
      description={full ? 'Your library is full. Delete something or ask an owner for more space.' : 'What is in the spaces you own.'}
      control={<Badge tone={full ? 'warning' : 'neutral'}>{storageText({bytes: held.bytes, storageLimit: held.limit}, formatBytes)}</Badge>}
    />
  )
}

export function AccountSettings() {
  const me = useMe()
  return (
    <>
      <Group cards id="account" title="Account">
        <SettingCard
          icon="user"
          title={me?.name ?? 'Loading…'}
          description={me ? (me.role === 'owner' ? 'Owner: can change everything on this server.' : 'Member: can do what the owner allowed.') : undefined}
          control={me && <Badge tone={me.role === 'owner' ? 'accent' : 'neutral'}>{roleLabel(me.role)}</Badge>}
        />
        <AccountPhoto />
        <Storage />
        {me?.role === 'owner' && <SettingCard icon="help" title="Setup guide" description="What the server does and where your files are kept, then the Get started list on Home." control={<Button onClick={openWelcome}>Open</Button>} />}
        <SettingCard icon="people" title="Switch person" description="Signs out here and lets someone else sign in on this browser." control={<Button onClick={() => void switchPerson()}>Switch person</Button>} />
        <SettingCard icon="close" title="Sign out" description="Ends the sign-in on this browser." control={<Button onClick={() => void signOut()}>Sign out</Button>} />
      </Group>
      <Group cards id="password" title="Change password">
        <SettingCard icon="lock" title="Change password" description="Pick a password you do not use anywhere else.">
          <PasswordForm />
        </SettingCard>
      </Group>
      <Group cards id="sessions" title="Signed-in devices" description="Browsers and devices that are signed in to your account. Sign out any you do not recognise.">
        <Sessions />
      </Group>
    </>
  )
}
