// Who may create, change, share and order spaces on a server. Only a space's owner changes it or says who else gets in; every id a person
// names that is not theirs behaves as one that does not exist, so a space id cannot be probed.
import type {Snapshot} from '../../shared/contracts.js'
import type {LibraryRoutes, Space} from '../../shared/library.js'
import {describeAccess, parseAccess, sameAccess, tidyAccess, type SpaceAccess} from '../../shared/visibility.js'
import type {DownloadManager} from '../manager.js'
import {NOT_ALLOWED} from './guard.js'
import {folderForNewSpace, ownSpaceId, routesFor} from './personSpaces.js'
import type {SpaceAccessStore} from './spaceAccess.js'
import type {LibraryVisibility} from './visibility.js'

export type SpaceRuleDeps = {
  manager: DownloadManager
  access: SpaceAccessStore
  /** The Keepfin folder's root (a person's folders live inside it), or undefined when there is none. */
  root(): string | undefined
  primary(): string
  /** True for an id that is a real person. */
  isPerson(id: string): boolean
  nameOf(id: string): string
  audit(line: string): void
  /** Tells everyone connected that spaces or sharing changed, so each gets their own view again. */
  changed(): void
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const gone = () => new Error('That space no longer exists.')

/** The spaces in the library's list that a person owns. */
export const ownedSpaces = (deps: SpaceRuleDeps, personId: string): Space[] => deps.manager.getSettings().library.spaces.filter((space) => deps.access.ownerOf(space.id) === personId)

/** Whether this caller is held to the rules at all (the primary person alone in the library is not: the desktop's case). */
const held = (deps: SpaceRuleDeps, see: LibraryVisibility, personId: string) => see.restricted || personId !== deps.primary()

/** Creates or updates a space as [personId]. A new space is theirs, in their own folder; a space of someone else's is refused or, when hidden, treated as unknown. */
export async function saveSpace(deps: SpaceRuleDeps, def: unknown, personId: string, see: LibraryVisibility): Promise<Snapshot> {
  if (!isRecord(def)) return deps.manager.saveSpace(def)
  const {access: wanted, ...plain} = def
  if (!held(deps, see, personId)) {
    // the only person in the library: the space is saved as sent, then shared as asked
    await deps.manager.saveSpace(plain)
    if (wanted !== undefined) shareSpace(deps, plain.id, wanted, personId, see)
    return deps.manager.snapshot()
  }
  const requested = typeof plain.id === 'string' ? plain.id : ''
  const spaces = deps.manager.getSettings().library.spaces
  const existing = spaces.find((space) => space.id === requested)
  let id: string
  if (existing && deps.access.ownerOf(existing.id) === personId) id = existing.id
  else if (existing && see.standing(existing.id) !== undefined) throw new Error(NOT_ALLOWED)
  else id = ownSpaceId(personId, requested)
  const mine = spaces.find((space) => space.id === id)
  if (mine && deps.access.ownerOf(id) !== personId) throw gone()
  let folder = plain.folder
  if (personId !== deps.primary()) {
    const root = deps.root()
    if (plain.type === 'smart') folder = ''
    else if (mine) folder = mine.folder
    else if (root) folder = folderForNewSpace(root, personId, plain.name, spaces.map((space) => space.folder))
    else throw new Error('Spaces cannot be made here.')
  }
  // the record of who owns it comes first, so no one is told about the space before it has its owner
  if (!mine) deps.access.adopt(id, personId)
  try {
    await deps.manager.saveSpace({...plain, id, folder})
  } catch (error) {
    if (!mine) deps.access.forget(id)
    throw error
  }
  if (wanted !== undefined) shareSpace(deps, id, wanted, personId, see)
  return deps.manager.snapshot()
}

/** The owner says who else gets into the space; everyone connected is told so each gets their own view again. */
export function shareSpace(deps: SpaceRuleDeps, id: unknown, raw: unknown, personId: string, see: LibraryVisibility): void {
  const space = typeof id === 'string' ? deps.manager.getSettings().library.spaces.find((one) => one.id === id) : undefined
  if (!space || space.type !== 'folder' || see.standing(space.id) === undefined) throw gone()
  if (deps.access.ownerOf(space.id) !== personId) throw new Error(NOT_ALLOWED)
  const parsed = parseAccess(raw, deps.isPerson)
  const people = Object.fromEntries(Object.entries(parsed.people ?? {}).filter(([who]) => who !== personId))
  const next = tidyAccess({...parsed, people})
  if (sameAccess(deps.access.accessOf(space.id), next)) return
  deps.access.setAccess(space.id, next)
  const by = deps.nameOf(personId)
  deps.audit(next ? `space "${space.name}" shared by "${by}" with ${describeAccess(next, deps.nameOf)}` : `space "${space.name}" is no longer shared (by "${by}")`)
  deps.changed()
}

/** The settings keys that belong to the primary person's own Downloads space. */
const DOWNLOADS_KEYS = ['outDir', 'organization', 'filenameStyle']

/**
 * A settings patch as a held person may send it: spaces change only through the space editor, the two default spaces are chosen from
 * their own, and the primary person's Downloads folder is theirs alone.
 */
export function cleanSettingsPatch(deps: SpaceRuleDeps, patch: unknown, personId: string, see: LibraryVisibility): unknown {
  if (!held(deps, see, personId) || !isRecord(patch)) return patch
  const primary = personId === deps.primary()
  if (!primary && DOWNLOADS_KEYS.some((key) => key in patch)) throw new Error('Only the first owner changes this.')
  if (!isRecord(patch.library)) return patch
  const {spaces, routes, ...rest} = patch.library
  if (spaces !== undefined) throw new Error('Spaces are changed in the space editor.')
  if (routes === undefined) return patch
  const own = ownedSpaces(deps, personId)
  const current = routesFor(own, deps.access.routesOf(personId)) ?? {music: '', other: ''}
  const wanted = isRecord(routes) ? routes : {}
  const music = wanted.music ?? current.music
  const other = wanted.other ?? current.other
  // video and photo: absent keeps the current choice, null or empty means automatic
  const optional = (key: 'video' | 'photo') => (wanted[key] === undefined ? current[key] : wanted[key] || undefined)
  const video = optional('video')
  const photo = optional('photo')
  const ids = own.filter((space) => space.type === 'folder').map((space) => space.id)
  const bad = (id: unknown) => typeof id !== 'string' || !ids.includes(id)
  if (bad(music) || bad(other) || (video !== undefined && bad(video)) || (photo !== undefined && bad(photo))) throw new Error('Choose one of your spaces.')
  const chosen = {music, other, ...(video ? {video} : {}), ...(photo ? {photo} : {})} as LibraryRoutes
  // the primary person's routes are the settings' own: what they did not send stays as it is
  if (primary) return {...patch, library: {...rest, routes: {music, other, video: wanted.video, photo: wanted.photo}}}
  deps.access.setRoutes(personId, chosen)
  return {...patch, library: rest}
}

/** Puts the person's spaces in the order they sent; the spaces they cannot see keep their places. A list that is not exactly the ones they see is out of date. */
export async function reorderSpaces(deps: SpaceRuleDeps, ids: unknown, personId: string, see: LibraryVisibility): Promise<Snapshot> {
  if (!held(deps, see, personId)) return deps.manager.reorderSpaces(ids)
  if (!Array.isArray(ids) || ids.length > 600) throw new Error('Invalid space order.')
  const all = deps.manager.getSettings().library.spaces
  const visible = all.filter((space) => see.standing(space.id) !== undefined).map((space) => space.id)
  if (ids.length !== visible.length || new Set(ids).size !== ids.length || !ids.every((id) => visible.includes(id))) throw new Error('That list of spaces is out of date. Refresh and try again.')
  const order = [...(ids as string[])]
  return deps.manager.reorderSpaces(all.map((space) => (see.standing(space.id) !== undefined ? order.shift()! : space.id)))
}
