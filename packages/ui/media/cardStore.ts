// How big cards are and what stands under them, for every page. The shared core clamps what was saved.
import {useSyncExternalStore} from 'react'
import {readCardPrefs, type CardPrefs, type CardText} from '../../shared/core/layout'
import {readPreference, savePreference} from '../prefs'

const CARD_KEY = 'keepfin-card-prefs'

let cardPrefs = readCardPrefs(readPreference<unknown>(CARD_KEY, undefined))
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const getCardPrefs = () => cardPrefs
export const useCardPrefs = () => useSyncExternalStore(subscribe, getCardPrefs)

export function setCardPrefs(next: Partial<CardPrefs>) {
  cardPrefs = readCardPrefs({...cardPrefs, ...next})
  savePreference(CARD_KEY, cardPrefs)
  listeners.forEach((listener) => listener())
}
export const setCardScale = (scale: number) => setCardPrefs({scale})
/** Moves the card size by `delta` (0.05 is one step), to the nearest hundredth so repeated steps do not drift. */
export const stepCardScale = (delta: number) => setCardScale(Math.round((cardPrefs.scale + delta) * 100) / 100)
export const setCardText = (text: CardText) => setCardPrefs({text})
