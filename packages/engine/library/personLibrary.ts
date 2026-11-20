// A person's own library on a server: made on their first sign-in, counted for the People page, and either deleted or handed to
// another person when they are removed.
import fs from 'node:fs/promises'
import path from 'node:path'
import {isDeviceId} from '../../shared/library.js'
import type {LibraryIndex} from './index.js'
import {eraseFromTrash, listTrash} from './files.js'
import {defaultSpacesFor, personFolder, routesFor} from './personSpaces.js'
import {ownedSpaces, type SpaceRuleDeps} from './spaceRules.js'

export type PersonLibraryDeps = SpaceRuleDeps & {
  index: LibraryIndex
  /** Stops a person's downloads and clears their history. */
  endDownloads(personId: string): Promise<void>
}

export type Usage = {items: number; bytes: number}
export type RemoveChoice = 'delete' | 'move'

const making = new Map<string, Promise<void>>()

/** The person's default spaces, made once: empty, theirs, in their own folder. Safe to call on every request. */
export async function welcome(deps: PersonLibraryDeps, personId: string): Promise<void> {
  if (personId === deps.primary() || deps.access.welcomed(personId)) return
  const root = deps.root()
  if (!root) return
  const running = making.get(personId)
  if (running) return running
  const work = (async () => {
    const spaces = defaultSpacesFor(root, personId)
    for (const space of spaces) await fs.mkdir(space.folder, {recursive: true})
    // their ownership is recorded first, so nobody is told about the spaces before they have an owner
    for (const space of spaces) deps.access.adopt(space.id, personId)
    const settings = deps.manager.getSettings().library
    await deps.manager.updateSettings({library: {spaces: [...settings.spaces, ...spaces.filter((space) => !settings.spaces.some((one) => one.id === space.id))]}})
    const routes = routesFor(spaces)
    if (routes) deps.access.markWelcomed(personId, routes)
    deps.audit(`default spaces created for "${deps.nameOf(personId)}"`)
  })()
  making.set(personId, work)
  try {
    await work
  } finally {
    making.delete(personId)
  }
}

/** How many items and bytes each person owns (a pass over the library, for the People page). */
export function usageByPerson(deps: PersonLibraryDeps): Map<string, Usage> {
  const out = new Map<string, Usage>()
  for (const entry of deps.index.all()) {
    if (isDeviceId(entry.id)) continue
    const owner = deps.access.ownerOf(entry.space)
    const usage = out.get(owner) ?? {items: 0, bytes: 0}
    usage.items += 1
    usage.bytes += entry.size
    out.set(owner, usage)
  }
  return out
}

/** The default spaces' folder names a person's spaces live under are all inside their own folder; anything else is left alone. */
const insideTheirs = (root: string, personId: string, folder: string) => {
  const base = path.resolve(personFolder(root, personId))
  const target = path.resolve(folder)
  return target === base || target.startsWith(base + path.sep)
}

/** Removes a person's library: [choice] 'delete' takes their items and folders away, 'move' gives their spaces to [to] (the files stay where they are). */
export async function removeLibrary(deps: PersonLibraryDeps, personId: string, choice: RemoveChoice, to: string): Promise<{spaces: number; items: number}> {
  if (personId === deps.primary()) throw new Error('The first owner cannot be removed.')
  await deps.endDownloads(personId)
  const owned = ownedSpaces(deps, personId)
  const ids = new Set(owned.map((space) => space.id))
  const items = deps.index.all().filter((entry) => ids.has(entry.space))
  const who = deps.nameOf(personId)
  if (choice === 'move') {
    deps.access.transfer(personId, to)
    deps.access.release(personId)
    deps.audit(`library of "${who}" moved to "${deps.nameOf(to)}": ${owned.length} spaces, ${items.length} items`)
    deps.changed()
    return {spaces: owned.length, items: items.length}
  }
  const root = deps.root()
  deps.index.forgetPaths(items.map((entry) => entry.path))
  if (root) {
    const trashed = (await listTrash(root)).filter((entry) => ids.has(entry.space)).map((entry) => entry.id)
    if (trashed.length) await eraseFromTrash(root, trashed)
  }
  const settings = deps.manager.getSettings().library
  if (owned.length) await deps.manager.updateSettings({library: {spaces: settings.spaces.filter((space) => !ids.has(space.id))}})
  if (root) {
    for (const space of owned) if (space.folder && insideTheirs(root, personId, space.folder)) await fs.rm(space.folder, {recursive: true, force: true})
    await clearPersonFolder(root, personId)
  }
  deps.access.release(personId)
  deps.audit(`library of "${who}" deleted: ${owned.length} spaces, ${items.length} items`)
  deps.changed()
  return {spaces: owned.length, items: items.length}
}

/** Empties a person's folder but leaves their library's own records (`.keepfin`), which an open library may still write to; forgetPersonFolder removes the rest. */
async function clearPersonFolder(root: string, personId: string): Promise<void> {
  const base = personFolder(root, personId)
  for (const name of await fs.readdir(base).catch(() => [] as string[])) if (name !== '.keepfin') await fs.rm(path.join(base, name), {recursive: true, force: true})
  await fs.rmdir(base).catch(() => undefined)
}

/** Removes a person's folder for good, once their library is closed. */
export const forgetPersonFolder = (root: string, personId: string): Promise<void> => fs.rm(personFolder(root, personId), {recursive: true, force: true})