// What was looked for before, on this device only: a search is kept once something was opened from its results or Enter was pressed.
import {useSyncExternalStore} from 'react'
import {readPreference, savePreference} from '../prefs'

const KEY = 'keepfin-recent-searches'
const MOST = 8
let recent = readPreference<unknown[]>(KEY, [], Array.isArray).filter((entry): entry is string => typeof entry === 'string').slice(0, MOST)
const listeners = new Set<() => void>()

function set(next: string[]) {
  recent = next
  savePreference(KEY, next)
  listeners.forEach((listener) => listener())
}

export function keepSearch(text: string) {
  const word = text.trim()
  if (word.length < 2 || recent[0] === word) return
  set([word, ...recent.filter((entry) => entry.toLowerCase() !== word.toLowerCase())].slice(0, MOST))
}
export const forgetSearch = (text: string) => set(recent.filter((entry) => entry !== text))
export const forgetSearches = () => set([])

export const useRecentSearches = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => recent,
  )
