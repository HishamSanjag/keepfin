import {words} from '../platformWords'
import {linkRoute, linkWordsView} from '../../shared/core/places'
import type {ServerModeState} from '../../shared/serverMode'

/** The pure words and tone of the header's link button and its menu (Windows app). */

export type Route = 'home' | 'tailscale' | 'pc' | 'web'
export type Tone = 'success' | 'busy' | 'warning' | 'danger' | 'muted'
export type LinkKind = 'connected' | 'syncing' | 'offline' | 'signedOut' | 'removed' | 'paused' | 'none'

/** How an address reaches the server (decided in the shared core). */
export const routeOf = (url: string): Route => linkRoute(url)

export const kindOf = (state: ServerModeState | undefined): LinkKind => {
  if (!state?.connection) return 'none'
  switch (state.status.state) {
    case 'connected':
    case 'syncing':
    case 'offline':
    case 'signedOut':
    case 'removed':
    case 'paused':
      return state.status.state
    default:
      return 'none'
  }
}

export type LinkView = {kind: LinkKind; short: string; long: string; tone: Tone; pause: string | null; leave: string | null; forget: string | null}

/** The few words beside the picture, the full state line for the menu, and the dot's tone (decided in the shared core). */
export function linkView(state: ServerModeState | undefined): LinkView {
  const kind = kindOf(state)
  const route = state?.connection ? routeOf(state.connection.url) : 'web'
  const view = linkWordsView(kind, route, words.thisPc)
  return {kind, short: view.label, long: view.detail, tone: view.tone, pause: view.pause, leave: view.leave, forget: view.forget}
}

/** "192.168.1.10:8420" from "http://192.168.1.10:8420". */
export const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
