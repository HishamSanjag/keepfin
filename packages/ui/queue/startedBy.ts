// "by <name>" for a download another person started; only a Keepfin Server owner ever sees others' downloads.
import {useSyncExternalStore} from 'react'
import {serverMode} from '../bridge'
import {api, useMe} from '../server'
import type {Job} from '../../shared/contracts'

let names: Map<string, string> | undefined
let primaryId: string | undefined
let loading = false
const listeners = new Set<() => void>()

function loadNames() {
  if (loading) return
  loading = true
  api
    .people()
    .then(({people}) => {
      primaryId = people.find((person) => person.primary)?.id
      names = new Map(people.map((person) => [person.id, person.name]))
    })
    .catch(() => {})
    .finally(() => listeners.forEach((listener) => listener()))
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useStartedBy(job?: Pick<Job, 'owner'>): string {
  const me = useMe()
  const known = useSyncExternalStore(subscribe, () => names)
  if (!serverMode || !job || !me) return ''
  if (!known && me.role === 'owner') loadNames()
  // a download without a stamp belongs to the first owner
  const owner = job.owner ?? primaryId
  if (!owner || owner === me.id) return ''
  const name = known?.get(owner)
  return name ? `by ${name}` : ''
}
