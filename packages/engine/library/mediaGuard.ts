// Media addresses a person may open: an item id they cannot see is a 404 like an unknown one.
import {ownerOf, type JobCaller} from '../../shared/jobsFor.js'
import {HLS_PREFIX} from './browserPlayback.js'
import {parseMediaUrl} from './protocol.js'
import type {LibraryVisibility} from './visibility.js'

export type MediaGuardDeps = {
  visibility: LibraryVisibility
  caller: JobCaller
  primaryPersonId: string
  /** A finished download by id (its owner stamp). */
  job(id: string): {owner?: string} | undefined
}

/** False when the address names something hidden from the caller (it is then answered as not found). */
export function mayOpenMedia(url: string, deps: MediaGuardDeps): boolean {
  if (!deps.visibility.restricted) return true
  if (url.startsWith(HLS_PREFIX)) {
    let id: string | undefined
    try {
      id = decodeURIComponent(url.slice(HLS_PREFIX.length).split(/[/?#]/)[0])
    } catch {
      return true // not a real address: the normal path answers 404
    }
    return deps.visibility.seesId(id)
  }
  const target = parseMediaUrl(url)
  if (!target) return true
  if (target.kind === 'peer') return false
  if (target.kind === 'job') {
    const job = deps.job(target.id)
    // the file is in its person's library: an owner of the server reaches it only through a space shared with them
    return !!job && ownerOf(job, deps.primaryPersonId) === deps.caller.personId
  }
  return deps.visibility.seesId(target.id)
}
