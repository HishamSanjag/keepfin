// Settings › Storage on the server (owners): backups of a library, or everyone's, in a folder on the server computer.
import {useEffect, useId, useState, type FormEvent} from 'react'
import '../../styles/server.css'
import {Field} from '../../library/Field'
import {api, type Person, type ServerBackup} from '../../server'
import {formatBytes, plural} from '../../format'
import {Badge, Button, ConfirmInline, InlineAlert, Segmented, Select} from '../../ui/controls'
import {Dialog} from '../../ui/Dialog'
import {Group, SettingCard} from '../../ui/SettingCard'

const say = (error: unknown) => (error instanceof Error ? error.message : String(error))
const modeLabel = (mode: ServerBackup['mode']) => (mode === 'mirror' ? 'Mirror' : 'Backup')

function whenText(backup: ServerBackup) {
  if (backup.running) return 'Backing up…'
  return backup.lastRun ? `Last run ${new Date(backup.lastRun).toLocaleString()}` : 'Has not run yet'
}

function AddDialog({people, onClose, onAdded}: {people: Person[]; onClose: () => void; onAdded: () => void}) {
  const title = useId()
  const [path, setPath] = useState('')
  const [mode, setMode] = useState<ServerBackup['mode']>('backup')
  const [person, setPerson] = useState('everyone')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!path.trim()) return setError('Enter a folder on the server computer.')
    setBusy(true)
    setError('')
    try {
      await api.addBackup({path: path.trim(), mode, person})
      onAdded()
      onClose()
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title="Add a backup"
      labelledBy={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="backup-form" loading={busy}>
            Add backup
          </Button>
        </>
      }
    >
      <form id="backup-form" className="server-form" onSubmit={(event) => void submit(event)}>
        <span id={title} className="sr-only">
          Add a backup
        </span>
        <Field label="Folder on the server" htmlFor="backup-path" help="A folder the server can write to, for example a drive plugged into the server computer.">
          <input id="backup-path" className="input" autoFocus autoComplete="off" placeholder="/mnt/usb/keepfin" value={path} onChange={(event) => setPath(event.target.value)} />
        </Field>
        <Field label="How it follows your library">
          <Segmented<ServerBackup['mode']>
            label="How it follows your library"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              {value: 'backup', label: 'Backup'},
              {value: 'mirror', label: 'Mirror'},
            ]}
          />
          <p className="field-help">{mode === 'mirror' ? 'An exact copy. What you remove waits 30 days in its trash.' : 'Keeps earlier versions and what you delete.'}</p>
        </Field>
        <Field label="Whose library">
          <Select
            label="Whose library"
            value={person}
            onChange={setPerson}
            options={[{value: 'everyone', label: 'Everyone (a folder for each person)'}, ...people.map((item) => ({value: item.id, label: item.name}))]}
          />
        </Field>
        {error && <InlineAlert>{error}</InlineAlert>}
      </form>
    </Dialog>
  )
}

export function ServerBackups() {
  const [backups, setBackups] = useState<ServerBackup[]>()
  const [people, setPeople] = useState<Person[]>([])
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')

  const load = () =>
    api
      .backups()
      .then((result) => {
        setBackups(result.backups)
        setError('')
      })
      .catch((failure) => setError(say(failure)))
  useEffect(() => {
    void load()
    void api
      .people()
      .then((result) => setPeople(result.people))
      .catch(() => undefined)
  }, [])
  // a running backup is followed until it ends
  const running = backups?.some((backup) => backup.running)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => void load(), 3000)
    return () => window.clearInterval(timer)
  }, [running])

  async function act(id: string, work: () => Promise<unknown>) {
    setBusy(id)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(say(failure))
    } finally {
      setBusy('')
      await load()
    }
  }

  const whose = (backup: ServerBackup) => (backup.person === 'everyone' ? 'Everyone' : (people.find((item) => item.id === backup.person)?.name ?? 'A removed person'))

  return (
    <>
      <Group
        cards
        id="backups"
        title="Backups"
        description="Copies of a library, or everyone's, in a folder on the server computer. They run every 24 hours; Back up now runs one at once."
      >
        {error && <InlineAlert>{error}</InlineAlert>}
        {!backups && !error && <p className="muted">Loading…</p>}
        {backups?.length === 0 && <p className="muted">No backups yet.</p>}
        {backups?.map((backup) => (
          <SettingCard
            key={backup.id}
            icon="folder"
            title={
              <>
                {backup.path} <Badge tone="neutral">{modeLabel(backup.mode)}</Badge>
              </>
            }
            description={`${whose(backup)} · ${plural(backup.files, 'file')} · ${formatBytes(backup.bytes)} · ${whenText(backup)}`}
            control={
              <div className="inline-form">
                {backup.held && (
                  <Button size="sm" variant="primary" disabled={backup.running} loading={busy === backup.id + ':held'} onClick={() => void act(backup.id + ':held', () => api.runBackup(backup.id, true))}>
                    Apply reviewed changes ({backup.changes})
                  </Button>
                )}
                <Button size="sm" disabled={backup.running} loading={busy === backup.id} onClick={() => void act(backup.id, () => api.runBackup(backup.id))}>
                  Back up now
                </Button>
                <ConfirmInline
                  label="Remove"
                  confirmLabel="Remove"
                  disabled={backup.running}
                  prompt="Stop this backup? The files already in the folder stay there."
                  onConfirm={() => act(backup.id, () => api.removeBackup(backup.id))}
                />
              </div>
            }
          >
            {(backup.problem || backup.held) && (
              <>
                {backup.problem && <InlineAlert tone="warning">{backup.problem}</InlineAlert>}
                {backup.held && (
                  <InlineAlert tone="info">
                    This run would replace or remove {plural(backup.changes ?? 0, 'file')}. Review them, then apply: what is displaced stays in the backup's versions or the mirror's 30-day trash.
                  </InlineAlert>
                )}
              </>
            )}
          </SettingCard>
        ))}
        <div>
          <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
            Add backup
          </Button>
        </div>
      </Group>
      {adding && <AddDialog people={people} onClose={() => setAdding(false)} onAdded={() => void load()} />}
    </>
  )
}
