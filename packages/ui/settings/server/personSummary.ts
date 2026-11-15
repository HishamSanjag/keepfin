// Plain words for what a person on the server may do, and what they hold. Pure.
import type {Permissions, Person} from '../../server'
import {permissionLabels} from '../../server'

export function summary(person: {role: Person['role']; permissions: Permissions}): string {
  if (person.role === 'owner') return 'Runs the server: people, storage, downloads engine and settings.'
  const allowed = permissionLabels.filter(({key}) => person.permissions[key]).map(({label}) => label.toLowerCase())
  if (!allowed.length) return 'Can watch and listen only.'
  return `Can ${allowed.join(' and ')}.`
}

/** "No items yet" or "12 items · 3.4 GB": what the person owns in the library. */
export function holdings(person: {items?: number; bytes?: number}, size: (bytes: number) => string): string {
  const items = person.items ?? 0
  if (!items) return 'No items yet'
  return `${items.toLocaleString()} ${items === 1 ? 'item' : 'items'} · ${size(person.bytes ?? 0)}`
}

/** "3.4 GB of 10 GB" with a limit, "No limit" without one. */
export function storageText(person: {bytes?: number; storageLimit?: number}, size: (bytes: number) => string): string {
  return person.storageLimit ? `${size(person.bytes ?? 0) || '0 B'} of ${size(person.storageLimit)}` : 'No limit'
}

const GB = 1024 ** 3

/** The size field in gigabytes as bytes: empty is no limit (null), a number above zero is bytes, anything else is undefined (not valid). */
export function limitFromGb(text: string): number | null | undefined {
  const clean = text.trim().replace(',', '.')
  if (!clean) return null
  if (!/^\d+(\.\d+)?$/.test(clean)) return undefined
  const bytes = Math.round(Number(clean) * GB)
  return bytes > 0 && bytes <= 2 ** 50 ? bytes : undefined
}

/** The limit as the text of the size field (whole numbers stay whole). */
export function gbText(limit?: number): string {
  return limit ? String(Math.round((limit / GB) * 100) / 100) : ''
}