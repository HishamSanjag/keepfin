// What one caller is told: every answer and push goes through `personalize`, so the host decides in one place what a person
// on a Keepfin Server sees (their own downloads, favorites, playlists and settings, and no server paths). The primary person
// (the desktop's own person, the server's first owner) gets every value back unchanged.
import type {JobCaller} from '../shared/jobsFor.js'
import {jobsFor, ownerOf} from '../shared/jobsFor.js'
import type {Job, LibraryBatchPush, LibraryDeltaPush, PushEvent, Request, Settings, Snapshot} from '../shared/contracts.js'
import {keptSpaceMakers, type Collection, type LibraryItem, type LibrarySnapshot, type Space} from '../shared/library.js'
import type {LibraryIndex} from './library/index.js'
import {publicItem} from './library/parts/sanitize.js'
import type {SpaceAccessStore} from './library/spaceAccess.js'
import {unrestricted, visibilityFor, type LibraryVisibility} from './library/visibility.js'
import {routesFor} from './library/personSpaces.js'
import {hybridView} from './library/hybridView.js'
import type {LibraryOwnership} from './library/personLibraries.js'
import {overlayView, personalizeLibrary, primaryView, type PersonStateLike, type PersonView} from './library/personView.js'

/** The part of a person's saved preferences the host uses (apps/server's PersonPrefs fits it). */
export interface PersonPrefsLike {
  merge(settings: Settings): Settings
  apply(patch: Record<string, unknown>): void
  get(): {settings: Record<string, unknown>}
}

/** Where a person's own stores come from (a Keepfin Server supplies it; the desktop has none). */
export interface PeopleLike {
  forPerson(personId: string): {state: PersonStateLike; prefs: PersonPrefsLike}
  /** The folder a person's own files (activity, followed artists) live in. */
  folder(personId: string): string
  /** Everyone who follows artists (their file exists), so the periodic check reaches them all. */
  followers(): string[]
}

/** Events about the owner's own device and data that a person is never sent (activity and artists are targeted at their person). */
const OWNER_ONLY_EVENTS = new Set(['storage', 'setup', 'storageMove', 'copies', 'devices', 'combine', 'where'])

/** What one personal library action changed: the items whose favorite or plays differ, and the person's own playlists. */
export type PersonalChange = {itemIds?: string[]; collectionIds?: string[]; removedCollections?: string[]}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Only the file name: a server's folders stay on the server. */
export const baseName = (file: string): string => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1)

/** `path` (the one place a library item names a server folder) keeps just the file name; who added it stays with the owners. */
export function stripItem(item: LibraryItem): LibraryItem {
  const {addedBy: _addedBy, ...rest} = item
  return {...rest, path: baseName(item.path)}
}

/** `file`, `files` and `outputTemplate` name server folders; the file names stay. */
export function stripJob(job: Job): Job {
  const {outputTemplate: _template, ...rest} = job
  const out: Job = {...rest}
  if (job.file !== undefined) out.file = baseName(job.file)
  if (job.files) out.files = job.files.map(baseName)
  return out
}

/** `outDir` and each space's `folder` keep the last folder name only; `proxy` (it may hold a password) is blank. */
export function stripSettings(settings: Settings): Settings {
  return {
    ...settings,
    outDir: baseName(settings.outDir),
    proxy: '',
    library: {...settings.library, spaces: settings.library.spaces.map((space) => ({...space, folder: baseName(space.folder)}))},
  }
}

const stripCurrent = (operation: LibrarySnapshot['operation']): LibrarySnapshot['operation'] => {
  if (!operation) return operation
  const {current: _current, ...rest} = operation
  return rest
}

type Personalizer = {
  /** The view a caller's library requests run through: the index itself, or the person's own state over it. */
  view(caller: JobCaller): PersonView
  /** What the caller may see of the shared library. */
  visibility(caller: JobCaller): LibraryVisibility
  /** The caller's saved preferences. */
  prefs(caller: JobCaller): PersonPrefsLike
  /** The value as the caller may see it, or undefined when the caller is sent nothing (an event for someone else). */
  personalize<T>(value: T, caller: JobCaller): T | undefined
  /** The delta that tells a person about their own change (built after personalization; sent to that person only). */
  personalDelta(caller: JobCaller, change: PersonalChange, seq: number): LibraryDeltaPush
  /** What a person's library request changed, read from the request and its answer; undefined when it changed nothing of theirs. */
  changeOf(request: Request, answer: unknown): PersonalChange | undefined
}

export function createPersonalizer(deps: {
  index: LibraryIndex
  /** Who owns each space and who else gets in (the server's own file; empty on the desktop). */
  access: SpaceAccessStore
  people?: PeopleLike
  /** Whose library each thing belongs in (a server with a library per person); without it the first person's is the only one. */
  ownership?: LibraryOwnership
  primaryPersonId(): string
  /** Who started a download (undefined: the primary person). */
  jobOwner(id: string): string | undefined
  /** A person's name, for "from <name>" on a shared space. */
  nameOf?(personId: string): string | undefined
}): Personalizer {
  const {index} = deps
  const stores = (caller: JobCaller) => {
    if (!deps.people) throw new Error('This is not available here.')
    return deps.people.forPerson(caller.personId)
  }
  const isPrimary = (caller: JobCaller) => caller.personId === deps.primaryPersonId()
  const hides = (caller: JobCaller) => caller.role === 'person'

  /** Nothing is hidden from the primary person while every space is theirs; from anyone else, or once others own spaces, the rule applies. */
  const visibility = (caller: JobCaller): LibraryVisibility =>
    isPrimary(caller) && !deps.access.hasForeign ? unrestricted : visibilityFor(caller, {ownerOf: (space) => deps.access.ownerOf(space), accessOf: (space) => deps.access.accessOf(space), lookup: (id) => index.lookup(id)})

  /** A person's view of things kept in several libraries: their own fields on what is theirs, the state file for the rest. */
  const hybrid = (caller: JobCaller, ownership: LibraryOwnership): PersonView =>
    hybridView(
      index,
      stores(caller).state,
      {
        mine: (entry) => ownership.ownsItem(caller.personId, entry),
        mineList: (list) => ownership.ownsList(caller.personId, list),
        mineSpace: (id) => deps.access.ownerOf(id) === caller.personId,
        adopt: (id) => ownership.adoptList(caller.personId, id),
        device: isPrimary(caller),
      },
      undefined,
      visibility(caller),
    )

  const view = (caller: JobCaller): PersonView => {
    // the first person alone has nothing of anyone else's to tell apart
    if (deps.ownership && (!isPrimary(caller) || deps.access.hasForeign)) return hybrid(caller, deps.ownership)
    return isPrimary(caller) ? primaryView(index, visibility(caller)) : overlayView(index, stores(caller).state, undefined, visibility(caller))
  }

  /** A person's own playlists never list items that are gone from the library or hidden from them. */
  const alive = (list: Collection, see: LibraryVisibility): Collection => (list.kind === 'own' ? {...list, itemIds: list.itemIds.filter((id) => !!index.lookup(id) && see.seesId(id))} : list)

  /** A space as one caller is shown it: the owner reads who else gets in; anyone else reads whose it is and how far they reach. */
  const shown = (space: Space, caller: JobCaller, see: LibraryVisibility): Space => {
    const {access: _access, from: _from, level: _level, ...plain} = space
    if (space.id in keptSpaceMakers) return plain
    const owner = deps.access.ownerOf(space.id)
    if (owner === caller.personId) {
      const access = deps.access.accessOf(space.id)
      return access ? {...plain, access} : plain
    }
    const standing = see.standing(space.id)
    return {...plain, from: deps.nameOf?.(owner) ?? 'someone', ...(standing && standing !== 'own' ? {level: standing} : {})}
  }

  /** The spaces as the caller may see them: only the ones they own or share in, each marked with its owner or level. */
  const spacesOf = (spaces: Space[], caller: JobCaller): Space[] => {
    if (!deps.access.any && isPrimary(caller)) return spaces
    const see = visibility(caller)
    return see.spaces(spaces).map((space) => shown(space, caller, see))
  }

  /** The two spaces a person's downloads go to, as their screens should default to (the primary person keeps the library's own). */
  const routesOf = (settings: Settings, caller: JobCaller, spaces: Space[]) => {
    if (isPrimary(caller)) return settings.library.routes
    const own = spaces.filter((space) => deps.access.ownerOf(space.id) === caller.personId)
    return routesFor(own, deps.access.routesOf(caller.personId)) ?? settings.library.routes
  }

  function library<T extends LibrarySnapshot | LibraryDeltaPush | LibraryBatchPush>(value: T, caller: JobCaller): T {
    const mine = personalizeLibrary(value, view(caller)) as T & {items?: LibraryItem[]; collections?: Collection[]; operation?: LibrarySnapshot['operation']}
    const out = {...mine}
    const see = visibility(caller)
    if (out.collections) out.collections = out.collections.map((list) => alive(list, see))
    if (hides(caller)) {
      if (out.items) out.items = out.items.map(stripItem)
      if ('operation' in out) out.operation = stripCurrent(out.operation)
    }
    return out
  }

  function snapshot(value: Snapshot, caller: JobCaller): Snapshot {
    const settings = isPrimary(caller) ? value.settings : stores(caller).prefs.merge(value.settings)
    const jobs = jobsFor(value.jobs, caller, deps.primaryPersonId())
    const spaces = spacesOf(settings.library.spaces, caller)
    const withSpaces = {...settings, library: {...settings.library, spaces, routes: routesOf(settings, caller, spaces)}}
    return hides(caller) ? {...value, jobs: jobs.map(stripJob), settings: stripSettings(withSpaces)} : {...value, jobs, settings: withSpaces}
  }

  function personalize<T>(value: T, caller: JobCaller): T | undefined {
    if (!isObject(value)) return value
    // one person with nothing shared: every value goes back unchanged
    if (isPrimary(caller) && !deps.access.any) return value
    const type = value.type
    if (typeof type === 'string') {
      if (!isPrimary(caller) && OWNER_ONLY_EVENTS.has(type)) return undefined
      const event = value as unknown as PushEvent
      switch (event.type) {
        case 'snapshot':
          return {...event, snapshot: snapshot(event.snapshot, caller)} as T
        case 'progress': {
          if (caller.role === 'owner') return value
          const mine = event.progress.filter((one) => ownerOf({owner: deps.jobOwner(one.id)}, deps.primaryPersonId()) === caller.personId)
          return mine.length ? ({...event, progress: mine} as T) : undefined
        }
        case 'library':
          return {...event, library: library(event.library, caller)} as T
        case 'libraryDelta':
        case 'libraryBatch':
          return library(event, caller) as T
        default:
          return value
      }
    }
    // an answer
    if (Array.isArray(value.jobs) && isObject(value.settings)) return snapshot(value as unknown as Snapshot, caller) as T
    if (Array.isArray(value.items) && Array.isArray(value.collections) && Array.isArray(value.problems)) return library(value as unknown as LibrarySnapshot, caller) as T
    return value
  }

  function personalDelta(caller: JobCaller, change: PersonalChange, seq: number): LibraryDeltaPush {
    const personal = view(caller)
    const see = visibility(caller)
    const items = (change.itemIds ?? []).flatMap((id) => {
      const entry = index.lookup(id)
      return entry ? [publicItem(entry)] : []
    })
    const own = new Map(personal.ownPlaylists().map((list) => [list.id, list]))
    const collections = (change.collectionIds ?? []).flatMap((id) => (own.has(id) ? [alive(own.get(id)!, see)] : []))
    // the delta follows the shared stream's own number, so the next shared delta still fits
    const delta: LibraryDeltaPush = {type: 'libraryDelta', seq, base: seq}
    const shown = hides(caller) ? personalizeLibrary({...delta, items}, personal).items?.map(stripItem) : personalizeLibrary({...delta, items}, personal).items
    if (shown?.length) delta.items = shown
    if (collections.length) delta.collections = collections
    if (change.removedCollections?.length) delta.removedCollections = change.removedCollections
    return delta
  }

  function changeOf(request: Request, answer: unknown): PersonalChange | undefined {
    const ids = (): string[] => (Array.isArray(request.ids) ? request.ids : [request.id]).filter((id): id is string => typeof id === 'string')
    const listId = typeof request.id === 'string' ? [request.id] : []
    switch (request.op) {
      case 'libraryFavorite':
      case 'libraryPlayback':
        return {itemIds: ids()}
      case 'collectionSave':
      case 'playlistSave':
        return isObject(answer) && typeof answer.id === 'string' ? {collectionIds: [answer.id]} : undefined
      case 'collectionDelete':
      case 'playlistDelete':
        return {removedCollections: listId}
      case 'collectionAdd':
      case 'collectionRemove':
      case 'collectionReorder':
        return {collectionIds: listId}
      default:
        return undefined
    }
  }

  return {view, visibility, prefs: (caller) => stores(caller).prefs, personalize, personalDelta, changeOf}
}
