import {useEffect, useState} from 'react'
import type {Level, SpaceAccess} from '../../shared/visibility'
import {api, useMe, type Person} from '../server'
import {Segmented, Select} from '../ui/controls'
import {Field} from './Field'

type Choice = 'me' | 'everyone' | 'people'

const levelWords: Record<Level, string> = {view: 'View', add: 'Add', manage: 'Manage'}
const levelOptions = (Object.keys(levelWords) as Level[]).map((value) => ({value, label: levelWords[value]}))
const levelHelp: Record<Level, string> = {
  view: 'See, play and save to their device.',
  add: 'Also download, upload and import into it.',
  manage: 'Also rename, edit, tag, move and delete what is in it.',
}

const help: Record<Choice, string> = {
  me: 'Only you see what is in this space.',
  everyone: 'Everyone who signs in gets in, as far as the level you pick.',
  people: 'The people you choose get in, each as far as the level you pick.',
}

const choiceOf = (access: SpaceAccess): Choice => (access.everyone ? 'everyone' : Object.keys(access.people ?? {}).length ? 'people' : 'me')

/** Keepfin Server, the space's owner: who else gets in, and how far (View, Add or Manage). */
export function SpaceAccessField({access, onChange}: {access: SpaceAccess; onChange: (access: SpaceAccess) => void}) {
  const me = useMe()
  const [choice, setChoice] = useState<Choice>(() => choiceOf(access))
  const [people, setPeople] = useState<Person[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (choice !== 'people' || people) return
    let live = true
    api.people().then(
      (answer) => live && setPeople(answer.people.filter((person) => person.id !== me?.id)),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [choice, people, me?.id])
  const pick = (next: Choice) => {
    setChoice(next)
    onChange(next === 'me' ? {} : next === 'everyone' ? {everyone: access.everyone ?? 'view'} : {people: access.people ?? {}})
  }
  const setPerson = (id: string, level: Level | 'none') => {
    const next = {...(access.people ?? {})}
    if (level === 'none') delete next[id]
    else next[id] = level
    onChange({people: next})
  }
  const everyoneLevel = access.everyone ?? 'view'
  return (
    <Field label="Who can see this space" help={help[choice]}>
      <Segmented<Choice>
        label="Who can see this space"
        value={choice}
        onChange={pick}
        options={[
          {value: 'me', label: 'Only me'},
          {value: 'everyone', label: 'Everyone'},
          {value: 'people', label: 'Chosen people'},
        ]}
      />
      {choice === 'everyone' && (
        <div className="perm-grid" role="group" aria-label="What everyone may do">
          <Segmented<Level> label="What everyone may do" size="sm" value={everyoneLevel} onChange={(level) => onChange({everyone: level})} options={levelOptions} />
          <p className="small muted server-note">{levelHelp[everyoneLevel]}</p>
        </div>
      )}
      {choice === 'people' && (
        <div className="perm-grid" role="group" aria-label="People who can see this space">
          {failed && <p className="small muted server-note">The list of people could not be loaded.</p>}
          {people?.length === 0 && <p className="small muted server-note">There are no other people yet. Add them under Settings, People.</p>}
          {people?.map((person) => (
            <div className="perm-row" key={person.id}>
              <span>{person.name}</span>
              <Select<Level | 'none'>
                label={`What ${person.name} may do`}
                value={access.people?.[person.id] ?? 'none'}
                onChange={(level) => setPerson(person.id, level)}
                options={[{value: 'none', label: 'No access'}, ...levelOptions]}
              />
            </div>
          ))}
          <p className="small muted server-note">View: {levelHelp.view} Add: {levelHelp.add} Manage: {levelHelp.manage}</p>
        </div>
      )}
    </Field>
  )
}
