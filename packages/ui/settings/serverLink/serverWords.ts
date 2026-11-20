import type {ServerModeState} from '../../../shared/serverMode'
import {plural, relativeTime} from '../../format'

/** The pure words of the Server page and the header chip. */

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

export type ChipView = {label: string; tone: 'warning' | 'busy' | 'danger'; icon: string}

/** The header chip: only while a connection exists and something needs saying. Quiet when connected and idle. */
export function chipFor(state: ServerModeState | undefined): ChipView | null {
  if (!state?.connection) return null
  switch (state.status.state) {
    case 'offline':
      return {label: 'Server offline · working on this PC', tone: 'warning', icon: 'warning'}
    case 'syncing':
      return {label: 'Syncing…', tone: 'busy', icon: 'refresh'}
    case 'removed':
      return {label: 'Removed from the server', tone: 'danger', icon: 'warning'}
    case 'signedOut':
      return {label: 'Sign in to the server again', tone: 'danger', icon: 'key'}
    default:
      return null
  }
}

/** The state line on the connected page. */
export function stateLine(state: ServerModeState): string {
  const {state: link, pending} = state.status
  if (link === 'syncing') return pending ? `Syncing… · ${plural(pending, 'file')} to go` : 'Syncing…'
  if (link === 'offline') return 'Server offline · working on this PC'
  if (link === 'connected') return pending ? `Connected · ${plural(pending, 'file')} to go` : 'Connected'
  return 'Waiting for the server…'
}

export const lastSynced = (state: ServerModeState): string => (state.status.lastSyncAt ? relativeTime(state.status.lastSyncAt) : 'Not yet')
