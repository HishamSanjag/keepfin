import {useEffect, useState} from 'react'
import type {SpaceAccess} from '../../shared/visibility'
import {api, type Person} from '../server'
import {Segmented, Switch} from '../ui/controls'
import {Field} from './Field'

type Choice = 'owners' | 'everyone' | 'people'

const help: Record<Choice, string> = {
  owners: 'Only owners see what is in this space. People still see what they added themselves.',
  everyone: 'Everyone who signs in sees what is in this space.',
  people: 'Owners and the people you choose see what is in this space.',
}

const choiceOf = (access: SpaceAccess): Choice => (typeof access === 'object' ? 'people' : access)
const chosenIds = (access: SpaceAccess): string[] => (typeof access === 'object' ? access.people : [])

/** Keepfin Server, owners: who sees the items in a space. */
export function SpaceAccessField({access, onChange}: {access: SpaceAccess; onChange: (access: SpaceAccess) => void}) {
  const choice = choiceOf(access)
  const [people, setPeople] = useState<Person[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (choice !== 'people' || people) return
    let live = true
    api.people().then(
      (answer) => live && setPeople(answer.people.filter((person) => person.role === 'person')),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [choice, people])
  const chosen = new Set(chosenIds(access))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    onChange({people: [...next].sort()})
  }
  return (
    <Field label="Who can see this space" help={help[choice]}>
      <Segmented<Choice>
        label="Who can see this space"
        value={choice}
        onChange={(next) => onChange(next === 'people' ? {people: chosenIds(access)} : next)}
        options={[
          {value: 'owners', label: 'Only owners'},
          {value: 'everyone', label: 'Everyone'},
          {value: 'people', label: 'Chosen people'},
        ]}
      />
      {choice === 'people' && (
        <div className="perm-grid" role="group" aria-label="People who can see this space">
          {failed && <p className="small muted server-note">The list of people could not be loaded.</p>}
          {people?.length === 0 && <p className="small muted server-note">There are no other people yet. Add them under Settings, People.</p>}
          {people?.map((person) => (
            <div className="perm-row" key={person.id}>
              <span>{person.name}</span>
              <Switch label={person.name} checked={chosen.has(person.id)} onChange={(on) => toggle(person.id, on)} />
            </div>
          ))}
        </div>
      )}
    </Field>
  )
}
