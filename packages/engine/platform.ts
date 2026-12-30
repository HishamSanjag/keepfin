// What the host needs from the program around it. The Electron shell (main.ts) fills it from Electron; a server fills it from Node.
// An optional member means "this shell lacks it": the requests that need it answer that it is not available.
import type {UpdateChannel, UpdateState} from '../shared/updates.js'
import type {SecretBox} from './cloud/accounts.js'
import type {FirewallPort} from './net/firewall.js'
import type {NotificationPayload} from './notifications.js'
import type {SignInStore, Vault} from './signin/store.js'
import type {SignInWindows} from './signin/window.js'
import type {ShortcutShell} from './store/musicShortcut.js'
import type {ThumbnailImage} from './thumbnails.js'

/** The checker for updates, built once the queue exists (its channel, active downloads and ready callback come from the host). */
export type UpdatesPort = {
  action(op: string): Promise<UpdateState>
  setChannel(channel: UpdateChannel): Promise<void>
}

export type Platform = {
  /** Where the app keeps its data, and the person's own folders. */
  paths: {userData: string; music: string; videos: string; downloads: string; home: string}
  appVersion: string
  packaged: boolean
  tools: {execPath: string; electron: boolean; resources?: string}
  /** Shrinks a thumbnail to a bounded JPEG (or keeps what it cannot read). */
  resizeImage: (image: ThumbnailImage) => ThumbnailImage | undefined
  /** Tokens and device keys, encrypted with the system's secure storage. */
  secretBox: SecretBox
  signInVault: Vault
  /** The window that signs in to a site; made once the host has the sign-in store. */
  signInWindow?: (store: SignInStore) => SignInWindows
  /** Native dialogs. */
  pickFolder?: (defaultPath?: string) => Promise<string | undefined>
  pickFiles?: (kind: 'files' | 'folder') => Promise<string[] | undefined>
  savePlaylistFile?: (name: string) => Promise<string | undefined>
  saveReportDialog?: (text: string) => Promise<boolean>
  pickCookiesFile?: () => Promise<string | undefined>
  /** Files and links on this computer. */
  openPath?: (file: string) => Promise<string>
  showInFolder?: (file: string) => void
  openExternal?: (url: string) => Promise<void>
  trash: (file: string) => Promise<void>
  startDrag?: (file: string, art: string | undefined) => void
  /** Windows shortcuts for the music folder. */
  shortcuts?: ShortcutShell
  /** System notifications: the download alerts, and the follow and copies alerts. */
  notifications: {
    supported: boolean
    show: (payload: NotificationPayload, fail: (message: string) => void) => void
    progress: (value: number, indeterminate: boolean) => void
  }
  notify?: (note: {title: string; body: string; silent: boolean; kind: 'collections' | 'copies'}) => void
  /** Whether the person is looking at the app right now. */
  focused: () => boolean
  updates?: (deps: {channel: UpdateChannel; hasDownloads: () => boolean; onReady: (version: string) => void}) => UpdatesPort
  firewall?: FirewallPort
  /** Whether the connection is metered (a large download from another device asks first). */
  metered: () => Promise<boolean>
  /** Links in requests are checked against private addresses (a server taking requests from browsers). */
  guardLinks?: boolean
  relaunch: () => void
  quit: () => void
  /** The page's size and the look of its title bar (unchecked: it comes from the page). */
  windowScale?: (scale: number, look: unknown) => void
  /** The accent colour of the system, `#rrggbb`. */
  systemAccent?: () => string | undefined
  /** What Start over needs to start its helper: this process and the program to open again. */
  startOver?: {pid: number; execPath: string; relaunch?: string}
  /** Puts the saved app icon on the window and shortcuts; says whether the shortcuts failed. */
  applyIcon?: (changed: boolean) => {shortcutsFailed: boolean} | undefined
}
