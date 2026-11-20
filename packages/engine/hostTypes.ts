// The shapes of the host: who is asking, what a shell gets back from startHost, and what a shell may hand in.
import type {BrowserPlaybackFactory} from './library/browserPlayback.js'
import type {ArtistHost} from './library/artists.js'
import type {HostSync} from './library/hostSync.js'
import type {RemoveChoice, Usage} from './library/personLibrary.js'
import type {MediaRequest} from './library/protocol.js'
import type {PeopleLike} from './personalize.js'
import type {HostJobs} from './server/hostJobs.js'
import type {Request, SignInState, Snapshot} from '../shared/contracts.js'
import type {LibraryImportResult} from '../shared/library.js'
/** Who is asking: the desktop app is always its owner. */
export type Caller = {personId: string; role: 'owner' | 'person'}

export type Host = {
  handle(request: Request, caller: Caller): Promise<unknown>
  /** [caller]: a person gets a 404 for anything hidden from them, the same as for an unknown id. */
  media(request: MediaRequest, caller?: Caller): Promise<Response>
  /** The real file name behind a media id, for a download's Content-Disposition. */
  mediaName(kind: string, id: string): Promise<string | undefined>
  /** Imports a cookies file the server itself wrote (never a path a browser chose) as [caller]'s own sign-ins. */
  importCookiesFile(file: string, caller?: Caller): Promise<Snapshot | SignInState>
  /** The server's sign-ins, or whether members may use them, changed: nobody's earlier answers are kept. */
  signInsChanged(): void
  /** Throws, in plain words, when adding to this space would go over its owner's storage limit (an upload asks before it starts). */
  checkRoom(space: string, caller: Caller, bytes?: number): void
  snapshot(): Snapshot
  /** The folder of a space that stores files (undefined for an unknown or smart space); the server checks uploads against it. */
  spaceFolder(spaceId: string, caller?: Caller): string | undefined
  /** Moves a file the server itself received into a space, as [caller]. Never takes a path from a browser. */
  importUploaded(space: string, file: string, subfolder: string, caller: Caller): Promise<LibraryImportResult>
  /** Makes a person's own default spaces the first time they are seen (safe to call again). */
  welcome(personId: string): Promise<void>
  /** How many items and bytes each person owns (people with nothing are missing). */
  libraryUsage(): Record<string, Usage>
  /** Takes a person's library away: [choice] 'delete' removes their items and folders, 'move' gives their spaces to [to]. */
  removeLibrary(personId: string, choice: RemoveChoice, to: string): Promise<{spaces: number; items: number}>
  /** Closes a removed person's open stores so nothing rewrites their folder once it is deleted. */
  forgetPerson(personId: string): Promise<void>
  /** The value as [caller] may see it (a person's own view, no server paths), or undefined when they are sent nothing. */
  personalize<T>(value: T, caller: Caller): T | undefined
  /** A server only: what the sync routes read of each person's library (apps/server/routes/sync.ts). */
  sync?: HostSync
  /** A server only: the queue as a person, for downloads an app asks for. */
  jobs?: HostJobs
  /** Starts the background work (library scan, follow checks, the saved icon); call once the shell's window exists. */
  start(): void
  close(): Promise<void>
}

export type HostOptions = {
  /** The person whose downloads carry no owner stamp (the desktop's own person; the server sets its first owner). */
  primaryPersonId?: string | (() => string)
  /** Each person's own stores (a Keepfin Server); the desktop has none and only ever has its primary person. */
  people?: PeopleLike
  /** How an artist's channel and releases are found (tests supply stubs; the engine's own by default). */
  artistFetch?: Pick<ArtistHost, 'resolveChannel' | 'listReleases'>
  /** A server's conversion for browsers that cannot play a file as it is; the desktop app passes none. */
  playback?: BrowserPlaybackFactory
  /** True for an id that is a real person (a space is shared only with people); absent: every id counts. */
  knownPerson?: (personId: string) => boolean
  /** A person's name, for "from <name>" on a shared space and for the log. */
  personName?: (personId: string) => string | undefined
  /** One plain line about who owns or shares what, for the server's log. */
  audit?: (line: string) => void
  /** A person's storage limit in bytes (absent: none). */
  limitOf?: (personId: string) => number | undefined
  /** Whether members may use the first person's site sign-ins when they have none of their own for a site. */
  sharedSignIns?: () => boolean
  /** A line for the server's log. */
  log?: (level: 'info' | 'warn' | 'error', area: 'people' | 'download' | 'upload' | 'library', line: string) => void
  /** A server only: everyone has a library of their own in the Keepfin folder; this file lists them (person to library). */
  libraries?: {registryFile: string; /** Tests stop the first owner's rebuild at a named point, as a crash would. */ fault?(point: string): void | Promise<void>}
}

