// A person's own spaces on a server: the default ones a new person gets, the folders and ids their new spaces take, and which two
// take their downloads. Pure: nothing here reads or writes a disk.
import {createHash} from 'node:crypto'
import path from 'node:path'
import {defaultLibrarySettings, type LibraryRoutes, type Space} from '../../shared/library.js'

type Routes = LibraryRoutes

const tagOf = (personId: string) => createHash('sha256').update(personId).digest('hex').slice(0, 8)

/** The folder that holds everything one person owns. */
export const personFolder = (root: string, personId: string) => path.join(root, 'people', personId)

/** The default spaces of a fresh install, empty and owned by this person, each in their own folder (ids stay unique across people). */
export function defaultSpacesFor(root: string, personId: string): Space[] {
  const base = personFolder(root, personId)
  const fresh = defaultLibrarySettings({downloads: path.join(base, 'Downloads'), music: path.join(base, 'Music'), videos: path.join(base, 'Videos'), photos: path.join(base, 'Photos')})
  const tag = tagOf(personId)
  return fresh.spaces.filter((space) => space.type === 'folder').map((space) => ({...space, id: `${space.id}-${tag}`}))
}

/** The id a new space of this person gets for the id their page made up: never an id that exists for someone else, and the same one again for the same request. */
export const ownSpaceId = (personId: string, requested: unknown): string =>
  `s${createHash('sha256').update(`${personId}:${typeof requested === 'string' ? requested : ''}`).digest('hex').slice(0, 24)}`

const BAD_NAME = /[<>:"/\\|?*\u0000-\u001f]/g

/** A folder for a new space of this person, named after it and inside their own folder; [taken] are folders already in use. */
export function folderForNewSpace(root: string, personId: string, name: unknown, taken: readonly string[]): string {
  const clean = (typeof name === 'string' ? name : '').replace(BAD_NAME, '_').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60)
  const stem = clean || 'Space'
  const used = new Set(taken.map((folder) => folder.toLowerCase()))
  for (let n = 1; ; n++) {
    const folder = path.join(personFolder(root, personId), n === 1 ? stem : `${stem} (${n})`)
    if (!used.has(folder.toLowerCase())) return folder
  }
}

/** The spaces that take this person's downloads: the ones they chose while those still exist and are theirs, else their first music space and their first other space (videos and photos only when chosen: unset, they go by kind). A person with no record yet gets their Photos space for photos. */
export function routesFor(owned: readonly Space[], chosen?: Routes): Routes | undefined {
  const folders = owned.filter((space) => space.type === 'folder')
  if (!folders.length) return undefined
  const has = (id: string | undefined) => !!id && folders.some((space) => space.id === id)
  const music = has(chosen?.music) ? chosen!.music : (folders.find((space) => space.kind === 'music') ?? folders[0]).id
  const other = has(chosen?.other) ? chosen!.other : (folders.find((space) => space.kind === 'mixed') ?? folders[0]).id
  const video = has(chosen?.video) ? chosen!.video : undefined
  const photo = has(chosen?.photo) ? chosen!.photo : chosen ? undefined : folders.find((space) => space.id.startsWith('photos-'))?.id
  return {music, other, ...(video ? {video} : {}), ...(photo ? {photo} : {})}
}
