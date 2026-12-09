// Server mode in the Windows app (dev-docs/plans/SERVER-MODE.md): the shapes the renderer and the main process exchange. The renderer
// sends structured intent only; the connection itself (and its token) never leaves the main process.

/** What the connection to the server is doing. 'idle': nothing is connected, or this computer's library is not the server's yet. */
export type ServerLinkState = 'idle' | 'connected' | 'offline' | 'syncing' | 'removed' | 'signedOut' | 'paused'

/** A backup the server makes of this person's library (the server's answer to /api/v1/me/backups); [problem]: its last run failed; [files]: what it holds, told only for the person's own backup. */
export type ServerBackupFact = {id: string; mode: 'backup' | 'mirror'; lastRun?: number; problem?: true; running?: true; files?: number}

export interface ServerModeState {
  /** The server this computer is signed in to (absent when none). */
  connection?: {url: string; personName?: string; libraryId: string; /** Every address kept for the server; `url` is the one in use now. */ addresses: string[]; /** The person's profile photo as a data: URL; absent: initials. */ photo?: string; /** The server's backups that hold this person's library. */ backups?: ServerBackupFact[]}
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
  /** Spaces other people share with this person (absent until the server has been asked once). */
  shared?: SharedState
}

/** One thing marked "Keep on this PC". */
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

/** A Keepfin Server that answered a search (serverFind). */
export interface FoundServer {
  url: string
  version: string
  /** The server has no owner yet. */
  setup: boolean
  route: 'this' | 'lan' | 'tailscale'
}

export interface ServerConnectArgs {
  /** serverAddressAdd and serverAddressRemove. */
  address?: string
  /** serverJobAct: pause, resume, cancel or retry a download on the server, or take it to this PC (here). */
  job?: {requestId: string; action?: 'pause' | 'resume' | 'cancel' | 'retry' | 'here'}
  /** serverHistoryRemove: the record to remove from the history on every device. */
  historyId?: string
  /** serverKeepSet. */
  keep?: {mode: 'everything' | 'auto'; capBytes?: number}
  /** serverAlwaysSet: mark or unmark a space, playlist or item as always kept on this PC. */
  always?: {kind: AlwaysKind; id: string; on: boolean}
  /** serverSharedItems (spaceId, after, limit), serverSharedKeep (spaceId, on), serverSharedFavorite (itemId, on), serverSharedAddToPlaylist (itemId, playlistId). */
  shared?: {spaceId?: string; after?: string; limit?: number; on?: boolean; itemId?: string; playlistId?: string}
  /** serverPause: getFirst fetches every file only the server holds, then pauses. */
  pause?: {getFirst?: boolean}
  /** serverItemGet, serverItemRemove (itemIds): one item, or the items, on this PC. */
  items?: string[]
  /** serverFreeUp: with preview only counts what would be freed. */
  freeUp?: {preview?: boolean}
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
export const SERVER_OPS = ['serverConnect', 'serverFind', 'serverState', 'serverSyncNow', 'serverDisconnect', 'serverCombinePreview', 'serverCombineStart', 'serverCombineCancel', 'serverKeepSet', 'serverAlwaysSet', 'serverAddressAdd', 'serverAddressRemove', 'serverSharedState', 'serverSharedItems', 'serverSharedKeep', 'serverSharedFavorite', 'serverSharedAddToPlaylist', 'serverJobAct', 'serverHistory', 'serverHistoryRemove', 'serverJobPicture', 'serverPause', 'serverResume', 'serverPauseInfo', 'serverItemGet', 'serverItemRemove', 'serverFreeUp'] as const

/** A space someone else shares with this person, as this PC knows it (SERVER-MODE-SPEC 4.3.1). */
export interface SharedSpaceInfo {
  id: string
  name: string
  kind: 'music' | 'video' | 'mixed'
  ownerName: string
  level: 'view' | 'add' | 'manage'
  count: number
  bytes: number
  /** "Keep on this PC" is on: its files are copied here and play without the server. */
  kept: boolean
  /** Bytes of this space's files on this PC. */
  keptBytes: number
  /** Every file of the space is on this PC. */
  offlineReady: boolean
}

export interface SharedState {
  spaces: SharedSpaceInfo[]
  /** The server answers now; when false the lists are the last copy and only kept files play. */
  online: boolean
  /** When the lists were last brought up to date. */
  updatedAt?: number
}

/** One item of a shared space for the screens: never a path or a token. */
export interface SharedItemView {
  id: string
  title: string
  artist?: string
  album?: string
  albumArtist?: string
  track?: number
  disc?: number
  year?: number
  genre?: string
  duration?: number
  media: 'audio' | 'video' | 'image' | 'other'
  size: number
  addedAt: number
  hasArt: boolean
  /** Its file is on this PC. */
  kept: boolean
  /** Marked a favourite from this PC (a mark made on another device is not known here). */
  favorite?: boolean
}

export interface SharedItemsPage {
  items: SharedItemView[]
  next?: string
  online: boolean
}
/** What Pause and Leave ask first: how many items only the server holds (and their size), and how many this PC holds. */
export interface ServerPauseInfo {
  onlyOnServer: number
  onlyOnServerBytes: number
  held: number
}

/** serverItemRemove and serverFreeUp: what was freed, and the items kept back with the plain reason. */
export interface FreeUpResult {
  files: number
  bytes: number
  refused: {item: string; reason: string}[]
}

export const idleServerState: ServerModeState = {status: {state: 'idle'}, notOnServer: []}
