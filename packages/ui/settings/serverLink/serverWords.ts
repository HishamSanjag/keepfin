import {words} from '../../platformWords'
import type {ServerKeepState, ServerModeState} from '../../../shared/serverMode'
import {plural, relativeTime} from '../../format'

/** The pure words of the Server page. */

export type AddressCheck = {url: string; error?: undefined} | {url?: undefined; error: string}

/** "192.168.1.10:8420" is accepted as http://192.168.1.10:8420; anything that is not a web address is explained. */
export function checkAddress(text: string): AddressCheck {
  const typed = text.trim()
  if (!typed) return {error: 'Enter the address of your Keepfin Server.'}
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('scheme')
    return {url: url.origin + (url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, ''))}
  } catch {
    return {error: 'That address does not look right. It is something like http://192.168.1.10:8420.'}
  }
}

/** The state line on the connected page. */
export function stateLine(state: ServerModeState): string {
  const {state: link, pending} = state.status
  if (link === 'syncing') return pending ? `Syncing… · ${plural(pending, 'file')} to go` : 'Syncing…'
  if (link === 'offline') return `Server off · working on ${words.thisPc}`
  if (link === 'paused') return `Paused · ${words.thisPc} works on its own`
  if (link === 'connected') return pending ? `Connected · ${plural(pending, 'file')} to go` : 'Connected'
  return 'Waiting for the server…'
}

export const lastSynced = (state: ServerModeState): string => (state.status.lastSyncAt ? relativeTime(state.status.lastSyncAt) : 'Not yet')

/** One plain line about what the automatic part is doing. */
export function keepWords(keep: ServerKeepState): string {
  if (keep.mode === 'everything') return keep.chosen ? `Every file in your library comes down to ${words.thisPc}.` : `Every file comes down to ${words.thisPc}, because it has plenty of room. It switches to Automatic if the room runs short.`
  return `Your downloads on ${words.thisPc}, favourites and what you played lately. The oldest make room; what you chose below never does.`
}
