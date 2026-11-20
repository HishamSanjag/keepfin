// Server mode in the Windows app (dev-docs/plans/SERVER-MODE.md): the shapes the renderer and the main process exchange. The renderer
// sends structured intent only; the connection itself (and its token) never leaves the main process.

/** What the connection to the server is doing. 'idle': nothing is connected, or this computer's library is not the server's yet. */
export type ServerLinkState = 'idle' | 'connected' | 'offline' | 'syncing' | 'removed' | 'signedOut'

export interface ServerModeState {
  /** The server this computer is signed in to (absent when none). */
  connection?: {url: string; personName?: string; libraryId: string; /** Every address kept for the server; `url` is the one in use now. */ addresses: string[]}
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
  /** What this computer keeps of the server's files (absent until a server is connected). */
  keep?: ServerKeepState
  /** The library this computer holds is not the server's yet: show the Combine review (serverCombinePreview) to join it. */
  needsCombine?: boolean
}

/** One thing marked "Always on this PC". */
export interface KeptName {
  id: string
  name: string
}

export interface ServerKeepState {
  /** 'everything': every file comes down. 'auto': the always-kept ones plus what this PC uses most, up to capBytes. */
  mode: 'everything' | 'auto'
  /** False while the choice is the default (it follows the free space on the disk). */
  chosen: boolean
  /** The size of the automatic part (in 'auto'); 0 in 'everything'. */
  capBytes: number
  /** Bytes of the automatic files on this PC now. */
  usedBytes: number
  /** Bytes of the always-kept files on this PC now. */
  alwaysBytes: number
  always: {spaces: KeptName[]; playlists: KeptName[]; items: KeptName[]}
}

export type AlwaysKind = 'space' | 'playlist' | 'item'

export interface ServerConnectArgs {
  /** serverAddressAdd and serverAddressRemove. */
  address?: string
  /** serverKeepSet. */
  keep?: {mode: 'everything' | 'auto'; capBytes?: number}
  /** serverAlwaysSet: mark or unmark a space, playlist or item as always kept on this PC. */
  always?: {kind: AlwaysKind; id: string; on: boolean}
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
export const SERVER_OPS = ['serverConnect', 'serverState', 'serverSyncNow', 'serverDisconnect', 'serverCombinePreview', 'serverCombineStart', 'serverCombineCancel', 'serverKeepSet', 'serverAlwaysSet', 'serverAddressAdd', 'serverAddressRemove'] as const

export const idleServerState: ServerModeState = {status: {state: 'idle'}, notOnServer: []}
