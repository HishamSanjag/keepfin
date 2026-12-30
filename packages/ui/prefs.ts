import {useEffect, useState} from 'react'
import {getUiItem, setUiItem} from './uiPrefs'

export function readPreference<T>(key: string, fallback: T, valid?: (value: unknown) => boolean): T {
  try {
    const raw = getUiItem(key)
    if (raw === null) return fallback
    const value = JSON.parse(raw)
    return !valid || valid(value) ? value : fallback
  } catch {
    return fallback
  }
}
export function savePreference(key: string, value: unknown) {
  try {
    setUiItem(key, JSON.stringify(value))
  } catch {
    /* Storage can be blocked; the session keeps working without persistence. */
  }
}
/** Small per-viewer UI memory (collapsed panels, view modes). Never used for engine state. */
export function usePreference<T>(key: string, fallback: T, valid?: (value: unknown) => boolean) {
  const [value, setValue] = useState<T>(() => readPreference(key, fallback, valid))
  useEffect(() => savePreference(key, value), [key, value])
  return [value, setValue] as const
}

export function readScale(): number {
  try {
    const value = Number(getUiItem('keepfin-scale') || 100)
    return Number.isFinite(value) && value >= 80 && value <= 140 ? value : 100
  } catch {
    return 100
  }
}
