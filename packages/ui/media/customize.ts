// Which page is being arranged. The Customize panel at the right and the page itself both follow this; leaving the page, Esc or Done ends
// it and locks the page again.
import {useEffect, useSyncExternalStore} from 'react'
import type {PageId} from '../../shared/core/pages'
import {setPageLocked} from './pageStore'

export type Customizing = {page: PageId; phone: boolean; name: string; section?: string}

let now: Customizing | undefined
const listeners = new Set<() => void>()
function set(next: Customizing | undefined) {
  now = next
  listeners.forEach((listener) => listener())
}

export function startCustomizing(page: PageId, name: string, phone = false) {
  setPageLocked(page, phone, undefined, false)
  set({page, phone, name})
}
export function stopCustomizing() {
  if (!now) return
  setPageLocked(now.page, now.phone, undefined, true)
  set(undefined)
}
/** The section whose choices the panel shows open. */
export const pickSection = (section: string | undefined) => now && set({...now, section})

export const useCustomizing = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => now,
  )

/** For the page itself: whether it is being arranged; leaving the page or pressing Esc ends that. */
export function useArranging(page: PageId): Customizing | undefined {
  const active = useCustomizing()
  const mine = active?.page === page ? active : undefined
  useEffect(() => () => void (now?.page === page && stopCustomizing()), [page])
  useEffect(() => {
    if (!mine) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open], .menu, .popover')) stopCustomizing()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [!!mine])
  return mine
}
