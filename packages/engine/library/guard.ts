// Library requests from a person: every item, collection or space id they name that is hidden from them is swapped for an id that
// exists nowhere, so the operation answers exactly as it does for an unknown id. One place, so no operation has to remember.
import type {Request} from '../../shared/contracts.js'
import type {Collection} from '../../shared/library.js'
import type {LibraryVisibility} from './visibility.js'

/** Operations whose `id` names one item. */
const ITEM_ID = new Set([
  'libraryRename', 'libraryEditInfo', 'libraryOpen', 'libraryDetails', 'libraryReveal', 'libraryDrag', 'libraryPlayback', 'libraryFavorite',
  'libraryLyrics', 'libraryFindLyrics', 'libraryFindMusicVideo', 'libraryGetMusicVideo', 'libraryRemoveMusicVideo', 'libraryPrepare',
  'libraryDeleteFile', 'whereItem',
])
/** Operations whose `ids` name items. */
const ITEM_IDS = new Set(['libraryMove', 'libraryAddFrom', 'libraryTag', 'libraryFavorite', 'libraryDeleteFile', 'collectionAdd', 'collectionRemove', 'collectionReorder'])
/** Operations whose `id` names a downloaded collection. */
const COLLECTION_ID = new Set(['collectionFollow', 'collectionCheck', 'collectionReview', 'collectionOpened'])
/** Operations that name a space to put items in. */
const SPACE_FIELD = new Set(['libraryMove', 'libraryAddFrom', 'libraryImport'])

export type Guarded = {request: Request; restore<T>(answer: T): T}

export type GuardDeps = {
  visibility: LibraryVisibility
  /** A collection by id, or undefined when there is none. */
  collection(id: string): Collection | undefined
  spaceExists(id: string): boolean
}

export function guardRequest(original: Request, deps: GuardDeps): Guarded {
  const {visibility} = deps
  const request: Record<string, unknown> = {...original}
  const op = original.op
  const swapped = new Map<string, string>()
  const unknown = (id: string) => {
    const stand = `\u0000hidden-${swapped.size}`
    swapped.set(stand, id)
    return stand
  }
  const item = (id: unknown) => (typeof id === 'string' && !visibility.seesId(id) ? unknown(id) : id)
  const collectionVisible = (id: string) => {
    const found = deps.collection(id)
    return !!found && found.kind !== 'own' && !!visibility.collection(found)
  }

  if (ITEM_ID.has(op) && request.id !== undefined) request.id = item(request.id)
  if (ITEM_IDS.has(op) && Array.isArray(request.ids)) request.ids = request.ids.map(item)
  if (COLLECTION_ID.has(op) && typeof request.id === 'string' && !collectionVisible(request.id)) request.id = unknown(request.id)
  if (op === 'libraryAddFrom' && Array.isArray(request.collectionIds)) {
    // a collection adds the items of it the person can see, never the rest
    const ids = Array.isArray(request.ids) ? [...request.ids] : []
    for (const id of request.collectionIds) {
      const found = typeof id === 'string' ? deps.collection(id) : undefined
      if (found && found.kind !== 'own') ids.push(...(visibility.collection(found)?.itemIds ?? []))
    }
    request.ids = ids
    request.collectionIds = []
  }
  if (SPACE_FIELD.has(op) && typeof request.space === 'string' && deps.spaceExists(request.space) && !visibility.seesSpace(request.space)) request.space = unknown(request.space)
  if (op === 'spaceDelete' && typeof request.id === 'string' && !visibility.seesSpace(request.id)) request.id = unknown(request.id)

  return {
    request: request as Request,
    restore<T>(answer: T): T {
      if (!swapped.size || answer === undefined || answer === null) return answer
      let text = JSON.stringify(answer)
      for (const [stand, id] of swapped) text = text.split(JSON.stringify(stand).slice(1, -1)).join(JSON.stringify(id).slice(1, -1))
      return JSON.parse(text) as T
    },
  }
}
