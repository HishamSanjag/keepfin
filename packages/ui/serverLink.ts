// This PC's connection to a Keepfin Server (Windows app only): one external store fed by the `server` push, plus the calls the Server page makes.
import {useSyncExternalStore} from 'react'
import type {CombineArgs, CombineState} from '../shared/combine'
import type {Operation} from '../shared/contracts'
import {idleServerState, type AlwaysKind, type ServerConnectArgs, type ServerConnectResult, type ServerModeState} from '../shared/serverMode'
import {native, onPush, request, serverMode} from './bridge'
import type {CombineOps} from './settings/devices/combineApi'

export type ServerLinkSnapshot = {
  /** Undefined until the first answer. */
  state?: ServerModeState
  /** This PC took the server's library as its own and is about to restart into it. */
  joining: boolean
}

let snapshot: ServerLinkSnapshot = {joining: false}
const listeners = new Set<() => void>()
const set = (change: Partial<ServerLinkSnapshot>) => {
  snapshot = {...snapshot, ...change}
  listeners.forEach((listener) => listener())
}

export const useServerLink = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => snapshot,
  )

/** The server operations exist only in the Windows app: not in the browser preview, and never in the page Keepfin Server itself serves. */
export const serverLinkAvailable = native && !serverMode

/** Reads the state once and follows the pushes. Returns the stop function. */
export function startServerLink() {
  if (!serverLinkAvailable) return () => {}
  const off = onPush((event) => {
    if (event.type === 'server') set({state: event.state})
  })
  request<ServerModeState>({op: 'serverState'})
    .then((state) => set({state: snapshot.state ?? state}))
    // an engine without server mode simply has no connection to show
    .catch(() => set({state: snapshot.state ?? idleServerState}))
  return off
}

const ask = async (op: Operation, extra: {server?: ServerConnectArgs; combine?: CombineArgs} = {}) => request<ServerModeState>({op, ...extra})

export async function connectToServer(args: ServerConnectArgs): Promise<ServerConnectResult> {
  const result = await request<ServerConnectResult>({op: 'serverConnect', server: args})
  set({state: result.state, joining: !!result.joining})
  return result
}
export const syncServerNow = async () => set({state: await ask('serverSyncNow')})
export const leaveServer = async () => set({state: await ask('serverDisconnect'), joining: false})

/** The Combine step's calls with the server as the other library (its combine state has the device id "server"). */
export const serverCombineOps: CombineOps = {
  preview: () => request<CombineState>({op: 'serverCombinePreview', combine: {keep: 'theirs'}}),
  start: (keep) => request<CombineState>({op: 'serverCombineStart', combine: {keep}}),
  cancel: () => request<CombineState>({op: 'serverCombineCancel', combine: {keep: 'theirs'}}),
}
export const SERVER_COMBINE_ID = 'server'

/** Addresses of the server and what this PC keeps (Settings > Server). */
export const addServerAddress = async (address: string) => set({state: await request<ServerModeState>({op: 'serverAddressAdd', server: {address}})})
export const removeServerAddress = async (address: string) => set({state: await request<ServerModeState>({op: 'serverAddressRemove', server: {address}})})
export const setServerKeep = async (keep: NonNullable<ServerConnectArgs['keep']>) => set({state: await request<ServerModeState>({op: 'serverKeepSet', server: {keep}})})
/** Marks a space, playlist or item "Always on this PC" (or lets it go); the library screens call this too. */
export const setAlwaysOnThisPc = async (kind: AlwaysKind, id: string, on: boolean) => set({state: await request<ServerModeState>({op: 'serverAlwaysSet', server: {always: {kind, id, on}}})})
