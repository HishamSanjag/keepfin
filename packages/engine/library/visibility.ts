// What one caller sees and may do in the library, built from the shared rule (packages/shared/visibility.ts). Everything that sends a
// person library data or takes an item or space id from them asks this, so there is one answer.
import type {Collection, Space} from '../../shared/library.js'
import {keptSpaceMakers} from '../../shared/library.js'
import {atLeast, standingOf, type SpaceAccess, type Standing, type Viewer} from '../../shared/visibility.js'

type ItemRef = {space: string}

export type LibraryVisibility = {
  /** False for a caller nothing is hidden from (the desktop, or a library that only its first person has): nothing is filtered. */
  readonly restricted: boolean
  /** What the caller is to this space (own, or the shared level), or undefined when it is hidden from them. */
  standing(spaceId: unknown): Standing | undefined
  /** Whether the caller reaches [needs] in this space. */
  mayIn(spaceId: unknown, needs: Standing): boolean
  sees(item: ItemRef): boolean
  /** Whether this item id exists for the caller (an unknown id does not). */
  seesId(id: unknown): boolean
  /** The caller's standing in the space this item is in. */
  standingOfId(id: unknown): Standing | undefined
  seesSpace(spaceId: unknown): boolean
  /** The spaces as the caller may see them: the kept smart ones and the ones they own or share in. */
  spaces(spaces: readonly Space[]): Space[]
  /** A downloaded collection with the hidden items taken out; undefined when nothing visible is left. */
  collection(collection: Collection): Collection | undefined
}

export const unrestricted: LibraryVisibility = {
  restricted: false,
  standing: () => 'own',
  mayIn: () => true,
  sees: () => true,
  seesId: () => true,
  standingOfId: () => 'own',
  seesSpace: () => true,
  spaces: (spaces) => [...spaces],
  collection: (collection) => collection,
}

export type VisibilityDeps = {
  /** The person a space belongs to (the primary person when it has no record). */
  ownerOf(spaceId: string): string
  accessOf(spaceId: string): SpaceAccess | undefined
  lookup(id: string): ItemRef | undefined
}

/** A kept smart space (Favorites) belongs to nobody: it gathers what each person can see. */
const isShared = (spaceId: string) => spaceId in keptSpaceMakers

/** The visibility of one viewer. */
export function visibilityFor(viewer: Viewer, deps: VisibilityDeps): LibraryVisibility {
  const standing = (spaceId: unknown): Standing | undefined => {
    if (typeof spaceId !== 'string') return undefined
    if (isShared(spaceId)) return 'view'
    return standingOf(viewer, deps.ownerOf(spaceId), deps.accessOf(spaceId))
  }
  const standingOfId = (id: unknown) => {
    const item = typeof id === 'string' ? deps.lookup(id) : undefined
    return item ? standing(item.space) : undefined
  }
  const seesId = (id: unknown) => standingOfId(id) !== undefined
  const keep = (ids: string[] | undefined) => ids?.filter(seesId)
  return {
    restricted: true,
    standing,
    mayIn: (spaceId, needs) => atLeast(standing(spaceId), needs),
    sees: (item) => standing(item.space) !== undefined,
    seesId,
    standingOfId,
    seesSpace: (spaceId) => standing(spaceId) !== undefined,
    spaces: (spaces) => spaces.filter((space) => standing(space.id) !== undefined),
    collection(collection) {
      const itemIds = collection.itemIds.filter(seesId)
      if (!itemIds.length) return undefined
      const out: Collection = {...collection, itemIds}
      if (collection.coverItemId && !seesId(collection.coverItemId)) delete out.coverItemId
      if (collection.newItemIds) out.newItemIds = keep(collection.newItemIds)
      if (collection.removedItemIds) out.removedItemIds = keep(collection.removedItemIds)
      return out
    },
  }
}
