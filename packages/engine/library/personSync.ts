// What the server's sync routes need to know about a person's library, behind one small interface so the host fills it from its sessions.
import path from 'node:path'
import {netLibraryFor, type StoreLike} from '../net/storeLibrary.js'
import {formatVector, listSegments, vectorOf} from '../net/segments.js'
import type {NetLibrary} from '../net/types.js'

export interface PersonSyncLibrary {
  libraryId: string
  /** Segments, flush/rescan/hold, change notices and content lookup of this person's library. */
  lib: NetLibrary
  /** The absolute folders of the spaces this person owns: a file a device uploads must land inside one. */
  ownedRoots(): Promise<string[]> | string[]
}

export interface PersonSyncSource {
  /** The person's own library, or undefined when they have none (yet). */
  libraryFor(personId: string): Promise<PersonSyncLibrary | undefined>
}

export type PersonLibraryParts = {libraryId: string; root: string; records?: string; store: StoreLike}

/** Builds the source from the host's sessions: [libraryOf] finds a person's open store and where its records live. */
export function personSyncSource(options: {libraryOf(personId: string): Promise<PersonLibraryParts | undefined>; ownedRoots(personId: string): Promise<string[]> | string[]}): PersonSyncSource {
  const cache = new Map<string, {store: StoreLike; value: PersonSyncLibrary}>()
  return {
    async libraryFor(personId) {
      const parts = await options.libraryOf(personId)
      if (!parts) return undefined
      const kept = cache.get(personId)
      if (kept && kept.store === parts.store && kept.value.libraryId === parts.libraryId) return kept.value
      const value: PersonSyncLibrary = {
        libraryId: parts.libraryId,
        lib: netLibraryFor(parts.store, {libraryId: parts.libraryId, name: parts.libraryId, root: parts.root, records: parts.records}),
        ownedRoots: () => options.ownedRoots(personId),
      }
      cache.set(personId, {store: parts.store, value})
      return value
    },
  }
}

/** The library's version vector as the wire text. */
export async function vectorText(lib: Pick<NetLibrary, 'root' | 'records'>): Promise<string> {
  return formatVector(vectorOf(await listSegments(lib.root, lib.records)))
}

/** The absolute place a device's relative [rel] names, only when it stays inside one of [roots] (and inside [root]). */
export function targetInside(root: string, roots: readonly string[], rel: unknown): string | undefined {
  if (typeof rel !== 'string' || rel === '' || rel.length > 1000 || rel.includes('\0') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return undefined
  const target = path.resolve(root, rel)
  const within = (base: string) => {
    const relative = path.relative(path.resolve(base), target)
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
  }
  return within(root) && roots.some(within) ? target : undefined
}
