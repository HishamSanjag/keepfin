// Settings › People (owners only): who can sign in to this server, what each may do, passwords and removal.
import {useEffect, useId, useState, type FormEvent} from 'react'
import '../../styles/server.css'
import {Field} from '../../library/Field'
import {api, minPasswordLength, permissionLabels, roleLabel, useMe, type Permissions, type Person, type Role} from '../../server'
import {formatBytes} from '../../format'
import {Badge, Button, InlineAlert, Segmented, Switch} from '../../ui/controls'
import {Dialog} from '../../ui/Dialog'
import {Group, SettingCard} from '../../ui/SettingCard'
import {gbText, holdings, limitFromGb, storageText, summary} from './personSummary'

const say = (error: unknown) => (error instanceof Error ? error.message : String(error))
const starting: Permissions = {download: true, upload: true}

/** Adds a person, or edits one (name, role, permissions). */
function PersonDialog({person, onClose, onSaved}: {person?: Person; onClose: () => void; onSaved: () => void}) {
  const title = useId()
  const [name, setName] = useState(person?.name ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>(person?.role ?? 'person')
  const [permissions, setPermissions] = useState<Permissions>(person?.permissions ?? starting)
  const [limit, setLimit] = useState(gbText(person?.storageLimit))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Give them a name.')
    if (!person && password.length < minPasswordLength) return setError('Enter a temporary password.')
    const bytes = limitFromGb(limit)
    if (bytes === undefined) return setError('Enter the storage limit as a number of gigabytes, or leave it empty for no limit.')
    setBusy(true)
    setError('')
    try {
      if (person) await api.editPerson(person.id, {name: name.trim(), role, permissions, ...(bytes === (person.storageLimit ?? null) ? {} : {storageLimit: bytes})})
      else {
        const added = await api.addPerson({name: name.trim(), password, role, permissions})
        if (bytes !== null) await api.editPerson(added.person.id, {storageLimit: bytes})
      }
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
          <Field label="Temporary password" htmlFor="person-password" help="They can change it after signing in.">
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
              {value: 'person', label: 'Member'},
              {value: 'owner', label: 'Owner'},
            ]}
          />
        </Field>
        <div className="perm-grid" role="group" aria-label="Permissions">
          {role === 'owner' && <p className="small muted server-note">Owners run the server. They see another person's spaces only when shared with them.</p>}
          {permissionLabels.map(({key, label}) => (
            <div className="perm-row" key={key}>
              <span>{label}</span>
              <Switch label={label} checked={role === 'owner' || permissions[key]} disabled={role === 'owner'} onChange={(value) => setPermissions({...permissions, [key]: value})} />
            </div>
          ))}
        </div>
        <Field label="Storage limit (GB)" htmlFor="person-limit" help="What this person's own spaces may hold. Leave it empty for no limit. At the limit they cannot add more until they delete something.">
          <input id="person-limit" className="input" inputMode="decimal" autoComplete="off" placeholder="No limit" value={limit} onChange={(event) => setLimit(event.target.value)} />
        </Field>
        {error && <InlineAlert>{error}</InlineAlert>}
      </form>
    </Dialog>
  )
}

/** Removing someone who has items asks what happens to their library: delete it, or move it to the person removing them. */
function RemoveDialog({person, onClose, onRemoved}: {person: Person; onClose: () => void; onRemoved: () => void}) {
  const title = useId()
  const [choice, setChoice] = useState<'move' | 'delete'>('move')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const has = (person.items ?? 0) > 0
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.removePerson(person.id, has ? choice : undefined)
      onRemoved()
      onClose()
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={`Remove ${person.name}`}
      labelledBy={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" type="submit" form="remove-form" loading={busy}>
            {has && choice === 'delete' ? 'Delete their library and remove' : 'Remove person'}
          </Button>
        </>
      }
    >
      <form id="remove-form" className="server-form" onSubmit={(event) => void submit(event)}>
        <span id={title} className="sr-only">
          Remove person
        </span>
        <p>{person.name} is signed out and cannot sign in again.</p>
        {has ? (
          <Field label={`What happens to ${person.name}'s library (${holdings(person, formatBytes)})`}>
            <Segmented<'move' | 'delete'>
              label="What happens to their library"
              value={choice}
              onChange={setChoice}
              options={[
                {value: 'move', label: 'Move it to me'},
                {value: 'delete', label: 'Delete it'},
              ]}
            />
            <p className="field-help">
              {choice === 'move' ? 'Their spaces become yours, shared with nobody. The files stay where they are.' : 'Their items and folders are removed from the server for good.'}
            </p>
          </Field>
        ) : (
          <p className="muted">They have nothing in the library.</p>
        )}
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
    if (password.length < minPasswordLength) return setError('Enter a password.')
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
            <Field label="New password" htmlFor="reset-password">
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
  const [removing, setRemoving] = useState<Person>()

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

  return (
    <>
      <Group
        cards
        id="people"
        title="People"
        description="Everyone who can sign in to this server. Each person has their own library; an owner runs the server. For a member, pick what they may do."
      >
        {error && <InlineAlert>{error}</InlineAlert>}
        {!people && !error && <p className="muted">Loading…</p>}
        {people?.map((person) => (
          <SettingCard
            key={person.id}
            icon="user"
            title={
              <>
                {person.name} <Badge tone={person.role === 'owner' ? 'accent' : 'neutral'}>{roleLabel(person.role)}</Badge>
                {person.id === me?.id && <Badge>You</Badge>}
              </>
            }
            description={`${summary(person)} ${holdings(person, formatBytes)} · ${storageText(person, formatBytes)}.`}
            control={
              <div className="inline-form">
                <Button size="sm" onClick={() => setEditing(person)}>
                  Edit
                </Button>
                <Button size="sm" onClick={() => setResetting(person)}>
                  Reset password
                </Button>
                {person.id !== me?.id && (
                  <Button size="sm" onClick={() => setRemoving(person)}>
                    Remove
                  </Button>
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
      {removing && <RemoveDialog person={removing} onClose={() => setRemoving(undefined)} onRemoved={() => void load()} />}
    </>
  )
}
