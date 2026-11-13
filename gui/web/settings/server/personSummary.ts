// Plain words for what a person on the server may do. Pure.
import type {Permissions, Person} from '../../server'
import {permissionLabels} from '../../server'

export function summary(person: {role: Person['role']; permissions: Permissions}): string {
  if (person.role === 'owner') return 'Can do everything.'
  const allowed = permissionLabels.filter(({key}) => person.permissions[key]).map(({label}) => label.toLowerCase())
  if (!allowed.length) return 'Can watch and listen only.'
  return `Can ${allowed.join(', ')}.`
}
