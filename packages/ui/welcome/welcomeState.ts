// Whether the first-start guide is open: right after the owner account is made (the server sends the owner to /welcome), or from Settings.
import {useSyncExternalStore} from 'react'
import {serverMode} from '../bridge'

export const SERVER_GUIDE = 'https://github.com/HishamSanjag/keepfin/blob/main/docs/server.md'

let open =serverMode && typeof location !== 'undefined' && location.pathname === '/welcome'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

export function openWelcome() {
  open = true
  emit()
}
export function closeWelcome() {
  open = false
  emit()
}
export const useWelcome = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => open,
  )
