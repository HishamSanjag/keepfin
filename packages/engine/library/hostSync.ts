// What a server hands to its sync routes (apps/server/routes/sync.ts): each person's open library, the folders they own, how much they
// hold and whether a file of a given size still fits. Built from the host's own pieces so the routes know nothing of the index.
import path from 'node:path'
import type {Space} from '../../shared/library.js'
import type {LibrarySession} from '../store/persistence.js'
import {personSyncSource, type PersonSyncSource} from './personSync.js'
import type {PersonLibraries} from './personLibraries.js'
import {hostShared, type HostShared, type HostSharedDeps} from './hostShared.js'
import {refusal} from './storageLimit.js'

export interface HostSync {
  source: PersonSyncSource
  limits(personId: string): {storageLimit?: number; used: number}
  room(personId: string, bytes: number): string | undefined
  /** The spaces other people share with a person. */
  shared: HostShared
}

export interface HostSyncDeps {
  libraries: PersonLibraries
  /** The first owner's library (the Keepfin folder's own session). */
  primary: LibrarySession
  isPrimary(personId: string): boolean
  spaces(): Space[]
  ownerOf(spaceId: string): string
  limitOf?(personId: string): number | undefined
  usedBy(personId: string): number
  /** Saves what the index still holds in memory into the libraries, so a device is sent everything. */
  flush(): Promise<void>
  /** What the index and the people rules tell about shared spaces. */
  shared: Pick<HostSharedDeps, 'visibility' | 'itemsOf' | 'lookup' | 'artPath' | 'nameOf' | 'favoriteIds'>
}

export function hostSync(deps: HostSyncDeps): HostSync {
  const used = memo(deps.usedBy)
  const inner = personSyncSource({
    async libraryOf(personId) {
      await deps.libraries.ensure(personId)
      const session = deps.isPrimary(personId) ? deps.primary : deps.libraries.sessionOf(personId)
      if (!session) return undefined
      await session.ready
      const {libraryId, root, records} = session.folder
      return {libraryId, root, records, store: session.store, replicaId: session.folder.replicaId}
    },
    // a space's folder is absolute; files a device uploads must land inside a space its person owns
    reserved: (personId) => (deps.isPrimary(personId) ? [path.join(deps.primary.folder.root, 'people')] : []),
    ownedRoots: (personId) => deps.spaces().filter((space) => space.folder && deps.ownerOf(space.id) === personId).map((space) => space.folder!),
  })
  const source: PersonSyncSource = {
    async libraryFor(personId) {
      const mine = await inner.libraryFor(personId)
      return mine && {...mine, lib: {...mine.lib, flush: async () => (await deps.flush(), mine.lib.flush())}}
    },
  }
  const sessionOf = (personId: string) => (deps.isPrimary(personId) ? deps.primary : deps.libraries.sessionOf(personId))
  const shared = hostShared({
    ...deps.shared,
    spaces: deps.spaces,
    ownerOf: deps.ownerOf,
    async contents(ownerId) {
      const session = sessionOf(ownerId)
      const found = new Map<string, {content: string; size: number}>()
      if (!session) return found
      await session.ready
      for (const view of (await session.store.views()).items) if (view.status === 'present' && view.heads.length === 1) found.set(view.id, {content: view.heads[0].content, size: view.heads[0].size})
      return found
    },
    async findFile(ownerId, content) {
      return (await (await inner.libraryFor(ownerId))?.lib.findContent(content)) ?? null
    },
  })
  return {
    source,
    shared,
    limits: (personId) => ({storageLimit: deps.limitOf?.(personId), used: used(personId)}),
    room: (personId, bytes) => (deps.limitOf ? refusal(personId, personId, deps.limitOf, used, bytes) : undefined),
  }
}

/** The usage of a person, kept for a few seconds: every hello and upload would otherwise walk the whole library. */
function memo(read: (personId: string) => number, ms = 5000): (personId: string) => number {
  const kept = new Map<string, {at: number; value: number}>()
  return (personId) => {
    const hit = kept.get(personId)
    if (hit && Date.now() - hit.at < ms) return hit.value
    const value = read(personId)
    kept.set(personId, {at: Date.now(), value})
    return value
  }
}
