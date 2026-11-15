// A person's optional storage limit: what counts, when a new download, upload or import is refused, and what the person is told.
import {formatBytes} from '../../shared/contracts.js'

const size = (bytes: number) => formatBytes(bytes) || '0 B'

/** True when the person holds at least their limit (no limit: never). A download that is already running is not asked again. */
export function isFull(used: number, limit: number | undefined): boolean {
  return limit !== undefined && used >= limit
}

/** What a person is told when their own library has no room: how much they hold and what they may. */
export const ownFullMessage = (used: number, limit: number) => `Your library is full (${size(used)} of ${size(limit)}). Delete something or ask an owner for more space.`

/** What a person is told when one file is bigger than the room they have left. */
export const noRoomMessage = (used: number, limit: number, adding: number) => `This file (${size(adding)}) does not fit: your library holds ${size(used)} of ${size(limit)}. Delete something or ask an owner for more space.`

/** Adding to a space someone else shares counts against that person, whose numbers are theirs to see. */
export const sharedFullMessage = 'This space is full. Ask whoever shares it with you to make room.'

/**
 * The message when adding to a space is refused, or undefined when there is room. [actor] adds; [holder] owns the space and so pays for it.
 * [usedBy] is only called for a holder who has a limit. [adding] is the size of what comes in, when it is known (an upload).
 */
export function refusal(actor: string, holder: string, limitOf: (person: string) => number | undefined, usedBy: (person: string) => number, adding = 0): string | undefined {
  const limit = limitOf(holder)
  if (limit === undefined) return undefined
  const used = usedBy(holder)
  const full = isFull(used, limit)
  if (!full && used + adding <= limit) return undefined
  if (holder !== actor) return sharedFullMessage
  return full ? ownFullMessage(used, limit) : noRoomMessage(used, limit, adding)
}
