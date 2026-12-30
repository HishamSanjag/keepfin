import {isPrerelease, isValidVersion, type UpdateChannel} from './core/versions.js'

// Version order, channel selection and release-notes highlights are decided by the shared core
// (core/, see ./core/versions.ts); they are re-exported here so call sites keep importing from this module.
export {compareReleases, isPrerelease, isValidVersion, pickRelease, releaseHighlights, whatsNewDue} from './core/versions.js'
export type {UpdateChannel}

export type UpdateState = {
  current: string
  /** Which releases are offered: stable only, or the newest of stable and beta. */
  channel: UpdateChannel
  /** installed = the Setup edition, the only one that updates itself; the others (unsupported: a Mac) are told and updated by hand. */
  mode: 'installed' | 'portable' | 'msi' | 'development' | 'unsupported'
  phase:
    | 'idle'
    | 'checking'
    | 'available'
    | 'current'
    | 'downloading'
    | 'ready'
    | 'error'
  version?: string
  notes?: string
  notesVersion?: string
  percent?: number
  checkedAt?: number
  message?: string
}
/** A copy run from the source has no releases to compare with. */
export const canCheck = (mode: UpdateState['mode'] | undefined) => !!mode && mode !== 'development'
const releases = 'https://github.com/HishamSanjag/keepfin/releases'
export const releasePage = `${releases}/latest`

/** The page to download from: the offered version's own, as "latest" never leads to a beta. */
export function pageToOpen(state: Pick<UpdateState, 'current' | 'version'>): string {
  if (state.version && isValidVersion(state.version)) return `${releases}/tag/v${state.version}`
  return isPrerelease(state.current) ? releases : releasePage
}

/** Shown when a beta build has Stable selected and nothing newer than it exists on Stable. */
export function betaStableNote(state: Pick<UpdateState, 'current' | 'channel' | 'phase' | 'mode'>): string | undefined {
  if (state.channel !== 'stable' || !isPrerelease(state.current) || state.phase !== 'current') return
  const next = state.mode === 'installed' ? 'You’ll move to the next stable version automatically when it’s released.' : 'Keepfin tells you when the next stable version is out.'
  return `You’re on beta ${state.current}. ${next} Your library and settings stay.`
}
