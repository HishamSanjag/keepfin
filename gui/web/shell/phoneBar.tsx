// The phone's top bar has two slots that the page being shown fills: a detail page puts its back arrow and name there (instead of the tab's
// name), and a page with tools (a space) puts its icon buttons there. They are drawn into the bar with portals.
import {useSyncExternalStore, type ReactNode} from 'react'
import {createPortal} from 'react-dom'
import {Icon} from '../ui/Icon'
import {usePhone} from './phone'

type Slots = {page: HTMLElement | null; actions: HTMLElement | null}
let slots: Slots = {page: null, actions: null}
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const claim = (name: keyof Slots) => (node: HTMLElement | null) => {
  if (slots[name] === node) return
  slots = {...slots, [name]: node}
  listeners.forEach((listener) => listener())
}
export const pageSlot = claim('page')
export const actionsSlot = claim('actions')
const useSlot = (name: keyof Slots) =>
  useSyncExternalStore(
    subscribe,
    () => slots[name],
    () => null,
  )

/** On a phone, the back arrow and the name of a detail page take the top bar's place of the tab name. */
export function PhoneBarTitle({title, onBack}: {title: ReactNode; onBack: () => void}) {
  const slot = useSlot('page')
  if (!usePhone() || !slot) return null
  return createPortal(
    <>
      <button type="button" className="phone-bar-back" aria-label="Back" onClick={onBack}>
        <Icon name="arrowLeft" size={22} />
      </button>
      <span className="phone-title phone-page-title">{title}</span>
    </>,
    slot,
  )
}

/** On a phone, icon buttons of the page go to the top bar, before the bell. */
export function PhoneBarActions({children}: {children: ReactNode}) {
  const slot = useSlot('actions')
  if (!usePhone() || !slot) return null
  return createPortal(children, slot)
}
