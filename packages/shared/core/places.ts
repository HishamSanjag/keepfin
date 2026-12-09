// Adapter for the shared core's places logic (core places/): the one state of an item on a device, its actions, the words of
// "Free up space", the vocabulary of plan section 11 and the words of the status button and its dialogs. The core decides the same way
// on Windows and on the phone; this is the only file that imports it. `device` is "this PC" or "this phone".
import {
  placesDeviceMusic,
  placesFreeUpButton,
  placesFreeUpConfirm,
  placesFreeUpDone,
  placesFreeUpNothing,
  placesItemActions,
  placesItemPlace,
  placesKeepOn,
  placesLeaveDialog,
  placesLinkPill,
  placesLinkRoute,
  placesLinkView,
  placesPillSyncDelayMs,
  placesOnlyOn,
  placesPauseDialog,
  placesRemovedDialog,
  placesStopKeeping,
} from '../../../build/core-js/keepfin-core.mjs'

/** A place other than this device and the server that holds the item; `kind` is device, drive or cloud. */
export type OtherHolder = {name: string; kind: 'device' | 'drive' | 'cloud'; reachable: boolean; playable: boolean}

export type PlaceFacts = {
  fileHere: boolean
  /** This device's records say it holds the file, but the file is gone. */
  missingHere?: boolean
  /** Percent 0-100 (-1 unknown) while the file is being copied here. */
  comingProgress?: number
  serverHolds?: boolean
  serverReachable?: boolean
  others?: readonly OtherHolder[]
  noRoomOnServer?: boolean
  /** This device uses a server now (connected, not paused): Keep and Get work only through it. Unset: when the server holds it or answers. */
  withServer?: boolean
}

export type PlaceKind = 'here' | 'server' | 'place' | 'unreachable' | 'coming' | 'onlyHere' | 'missing'
export type CardMark = 'none' | 'cloud' | 'place' | 'dimmed' | 'progress' | 'upArrow' | 'warning'
export type ItemPlace = {kind: PlaceKind; place: string | null; reason: string | null; progress: number; noRoomOnServer: boolean; plays: boolean; mark: CardMark; line: string}
export type ItemAction = {id: 'play' | 'keep' | 'get' | 'remove' | 'delete' | 'where'; label: string; enabled: boolean; reason: string | null}

const others = (facts: PlaceFacts) => facts.others ?? []

export function itemPlace(facts: PlaceFacts, device: string): ItemPlace {
  const o = others(facts)
  return JSON.parse(
    placesItemPlace(
      facts.fileHere, facts.missingHere ?? false, facts.comingProgress ?? null, facts.serverHolds ?? false, facts.serverReachable ?? false,
      o.map((h) => h.name), o.map((h) => h.kind), o.map((h) => h.reachable), o.map((h) => h.playable), facts.noRoomOnServer ?? false, device,
    ),
  ) as ItemPlace
}

export function itemActions(facts: PlaceFacts, kept: boolean, device: string): ItemAction[] {
  const o = others(facts)
  return JSON.parse(
    placesItemActions(
      facts.fileHere, facts.missingHere ?? false, facts.comingProgress ?? null, facts.serverHolds ?? false, facts.serverReachable ?? false,
      o.map((h) => h.name), o.map((h) => h.kind), o.map((h) => h.reachable), o.map((h) => h.playable),
      facts.withServer ?? ((facts.serverHolds ?? false) || (facts.serverReachable ?? false)), kept, device,
    ),
  ) as ItemAction[]
}

export const freeUpButton = (device: string): string => placesFreeUpButton(device)
export const freeUpConfirm = (bytes: number, hasServer: boolean): string => placesFreeUpConfirm(bytes, hasServer)
export const freeUpNothing = (): string => placesFreeUpNothing()
export const freeUpDone = (bytes: number, files: number): string => placesFreeUpDone(bytes, files)

export const keepOn = (device: string): string => placesKeepOn(device)
export const stopKeeping = (device: string): string => placesStopKeeping(device)
export const onlyOn = (device: string): string => placesOnlyOn(device)
export const deviceMusicCaption = (device: string): string => placesDeviceMusic(device)

export type LinkRoute = 'home' | 'tailscale' | 'pc' | 'web'
export type LinkState = 'connected' | 'syncing' | 'offline' | 'signedOut' | 'removed' | 'paused' | 'none'
export type LinkTone = 'success' | 'busy' | 'warning' | 'danger' | 'muted'
export type LinkWordsView = {kind: LinkState; label: string; detail: string; tone: LinkTone; pause: string | null; leave: string | null; forget: string | null}
export type DialogWords = {message: string; primary: string; secondary: string | null; cancel: string | null}

export const linkRoute = (address: string): LinkRoute => placesLinkRoute(address) as LinkRoute
export const linkWordsView = (state: LinkState, route: LinkRoute, device: string): LinkWordsView => JSON.parse(placesLinkView(state, route, device)) as LinkWordsView
/** The words of the status pill in the middle of the top bar; null when all is well and it does not show. */
export const linkPill = (state: LinkState, device: string, roomy: boolean): string | null => placesLinkPill(state, device, roomy) || null
/** How long a sync runs before the pill says so. */
export const PILL_SYNC_DELAY_MS: number = placesPillSyncDelayMs()
export const pauseDialog = (onlyOnServer: number, sizeText: string, device: string): DialogWords => JSON.parse(placesPauseDialog(onlyOnServer, sizeText, device)) as DialogWords
export const leaveDialog = (held: number, onlyOnServer: number, device: string): DialogWords => JSON.parse(placesLeaveDialog(held, onlyOnServer, device)) as DialogWords
export const removedDialog = (device: string): DialogWords => JSON.parse(placesRemovedDialog(device)) as DialogWords
