// Settings › People (owners only): who can sign in to this server, what each may do, passwords and removal.
import {useEffect, useId, useState, type FormEvent} from 'react'
import '../../styles/server.css'
import {Field} from '../../library/Field'
import {api, minPasswordLength, permissionLabels, useMe, type Permissions, type Person, type Role} from '../../server'
import {Badge, Button, ConfirmInline, InlineAlert, Segmented, Switch} from '../../ui/controls'
import {Dialog} from '../../ui/Dialog'
import {Group, SettingCard} from '../../ui/SettingCard'
import {summary} from './personSummary'

const say = (error: unknown) => (error instanceof Error ? error.message : String(error))
const nobody: Permissions = {download: true, addFiles: false, delete: false, manageSpaces: false}

/** Adds a person, or edits one (name, role, permissions). */
function PersonDialog({person, onClose, onSaved}: {person?: Person; onClose: () => void; onSaved: () => void}) {
  const title = useId()
  const [name, setName] = useState(person?.name ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>(person?.role ?? 'person')
  const [permissions, setPermissions] = useState<Permissions>(person?.permissions ?? nobody)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Give them a name.')
    if (!person && password.length < minPasswordLength) return setError(`Use at least ${minPasswordLength} characters for the temporary password.`)
    setBusy(true)
    setError('')
    try {
      if (person) await api.editPerson(person.id, {name: name.trim(), role, permissions})
      else await api.addPerson({name: name.trim(), password, role, permissions})
      onSaved()
      onClose()
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={person ? `Edit ${person.name}` : 'Add a person'}
      labelledBy={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="person-form" loading={busy}>
            {person ? 'Save' : 'Add person'}
          </Button>
        </>
      }
    >
      <form id="person-form" className="server-form" onSubmit={(event) => void submit(event)}>
        <span id={title} className="sr-only">
          {person ? 'Edit person' : 'Add a person'}
        </span>
        <Field label="Name" htmlFor="person-name">
          <input id="person-name" className="input" autoFocus autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        {!person && (
          <Field label="Temporary password" htmlFor="person-password" help={`At least ${minPasswordLength} characters. They can change it after signing in.`}>
            <input id="person-password" className="input" type="text" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
        )}
        <Field label="Role">
          <Segmented<Role>
            label="Role"
            size="sm"
            value={role}
            onChange={setRole}
            options={[
              {value: 'person', label: 'Person'},
              {value: 'owner', label: 'Owner'},
            ]}
          />
        </Field>
        <div className="perm-grid" role="group" aria-label="Permissions">
          {role === 'owner' && <p className="small muted server-note">Owners can do everything.</p>}
          {permissionLabels.map(({key, label}) => (
            <div className="perm-row" key={key}>
              <span>{label}</span>
              <Switch label={label} checked={role === 'owner' || permissions[key]} disabled={role === 'owner'} onChange={(value) => setPermissions({...permissions, [key]: value})} />
            </div>
          ))}
        </div>
        {error && <InlineAlert>{error}</InlineAlert>}
      </form>
    </Dialog>
  )
}

function PasswordDialog({person, onClose}: {person: Person; onClose: () => void}) {
  const title = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (password.length < minPasswordLength) return setError(`Use at least ${minPasswordLength} characters.`)
    setBusy(true)
    setError('')
    try {
      await api.resetPassword(person.id, password)
      setDone(true)
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={`Reset password for ${person.name}`}
      labelledBy={title}
      onClose={onClose}
      footer={
        done ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="reset-form" loading={busy}>
              Reset password
            </Button>
          </>
        )
      }
    >
      <form id="reset-form" className="server-form" onSubmit={(event) => void submit(event)}>
        <span id={title} className="sr-only">
          Reset password
        </span>
        {done ? (
          <InlineAlert tone="info">The password is changed. Tell {person.name} the new one; they are signed out everywhere.</InlineAlert>
        ) : (
          <>
            <Field label="New password" htmlFor="reset-password" help={`At least ${minPasswordLength} characters.`}>
              <input id="reset-password" className="input" type="text" autoFocus autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
            {error && <InlineAlert>{error}</InlineAlert>}
          </>
        )}
      </form>
    </Dialog>
  )
}

export function PeopleSettings() {
  const me = useMe()
  const [people, setPeople] = useState<Person[]>()
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Person | 'new'>()
  const [resetting, setResetting] = useState<Person>()

  const load = () =>
    api
      .people()
      .then((result) => {
        setPeople(result.people)
        setError('')
      })
      .catch((failure) => setError(say(failure)))
  useEffect(() => {
    if (me?.role === 'owner') void load()
  }, [me?.role])

  if (me && me.role !== 'owner') return <InlineAlert tone="info">Only owners can manage people.</InlineAlert>

  async function remove(person: Person) {
    try {
      await api.removePerson(person.id)
      await load()
    } catch (failure) {
      setError(say(failure))
    }
  }

  return (
    <>
      <Group
        cards
        id="people"
        title="People"
        description="Everyone who can sign in to this server. Owners can do everything; for a person, pick what they may do."
      >
        {error && <InlineAlert>{error}</InlineAlert>}
        {!people && !error && <p className="muted">Loading…</p>}
        {people?.map((person) => (
          <SettingCard
            key={person.id}
            icon="user"
            title={
              <>
                {person.name} <Badge tone={person.role === 'owner' ? 'accent' : 'neutral'}>{person.role === 'owner' ? 'Owner' : 'Person'}</Badge>
                {person.id === me?.id && <Badge>You</Badge>}
              </>
            }
            description={summary(person)}
            control={
              <div className="inline-form">
                <Button size="sm" onClick={() => setEditing(person)}>
                  Edit
                </Button>
                <Button size="sm" onClick={() => setResetting(person)}>
                  Reset password
                </Button>
                {person.id !== me?.id && (
                  <ConfirmInline label="Remove" confirmLabel="Remove" prompt={`Remove ${person.name}? They are signed out and cannot sign in again.`} onConfirm={() => remove(person)} />
                )}
              </div>
            }
          />
        ))}
        <div>
          <Button variant="primary" icon="plus" onClick={() => setEditing('new')}>
            Add person
          </Button>
        </div>
      </Group>
      {editing && <PersonDialog person={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)} onSaved={() => void load()} />}
      {resetting && <PasswordDialog person={resetting} onClose={() => setResetting(undefined)} />}
    </>
  )
}
