// Which bottom sheet of the phone layout is open (one at a time).
import {useSyncExternalStore} from 'react'

type Sheet = 'person' | undefined
let open: Sheet
const listeners = new Set<() => void>()
const set = (next: Sheet) => {
  open = next
  listeners.forEach((listener) => listener())
}
export const openSheet = (sheet: NonNullable<Sheet>) => set(sheet)
export const closeSheet = () => open && set(undefined)
export const useSheet = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => open,
  )
