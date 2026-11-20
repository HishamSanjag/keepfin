// Server mode in the Windows app (dev-docs/plans/SERVER-MODE.md): the shapes the renderer and the main process exchange. The renderer
// sends structured intent only; the connection itself (and its token) never leaves the main process.

/** What the connection to the server is doing. 'idle': nothing is connected, or this computer's library is not the server's yet. */
export type ServerLinkState = 'idle' | 'connected' | 'offline' | 'syncing' | 'removed' | 'signedOut'

export interface ServerModeState {
  /** The server this computer is signed in to (absent when none). */
  connection?: {url: string; personName?: string; libraryId: string}
  status: {
    state: ServerLinkState
    lastSyncAt?: number
    /** Files still to come or go. */
    pending?: number
    /** Plain words about the last problem. */
    note?: string
  }
  /** Items whose file the server had no room for: "Only on this PC · no room on the server". */
  notOnServer: {item: string; message: string}[]
  /** The library this computer holds is not the server's yet: show the Combine review (serverCombinePreview) to join it. */
  needsCombine?: boolean
}

export interface ServerConnectArgs {
  url?: string
  person?: string
  password?: string
  deviceName?: string
}

/**
 * serverConnect: `joining` when this computer's library was empty and it is taking the server's library as its own (the app restarts
 * into it when done); `needsCombine` when it holds a library already (the screens show the Combine review with serverCombinePreview).
 */
export interface ServerConnectResult {
  state: ServerModeState
  joining?: boolean
  needsCombine?: boolean
}

/** The server* operations of the request contract (packages/shared/contracts.ts). */
export const SERVER_OPS = ['serverConnect', 'serverState', 'serverSyncNow', 'serverDisconnect', 'serverCombinePreview', 'serverCombineStart', 'serverCombineCancel'] as const

export const idleServerState: ServerModeState = {status: {state: 'idle'}, notOnServer: []}
