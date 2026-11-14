// What one caller sees of the library, built from the shared rule (packages/shared/visibility.ts). Everything that sends a person
// library data or takes an item id from them asks this, so there is one answer.
import type {Collection, Space} from '../../shared/library.js'
import {itemVisible, spaceListed, type SpaceAccess, type Viewer} from '../../shared/visibility.js'

type ItemRef = {space: string; addedBy?: string}

export type LibraryVisibility = {
  /** False for a viewer who is not restricted (an owner, the desktop): nothing is filtered. */
  readonly restricted: boolean
  sees(item: ItemRef): boolean
  /** Whether this item id exists for the viewer (an unknown id does not). */
  seesId(id: unknown): boolean
  /** Whether the space is listed for the viewer. */
  seesSpace(spaceId: unknown): boolean
  /** Spaces as the viewer may see them: smart spaces and the ones listed. */
  spaces(spaces: readonly Space[]): Space[]
  /** A downloaded collection with the hidden items taken out; undefined when nothing visible is left. */
  collection(collection: Collection): Collection | undefined
}

export const unrestricted: LibraryVisibility = {
  restricted: false,
  sees: () => true,
  seesId: () => true,
  seesSpace: () => true,
  spaces: (spaces) => [...spaces],
  collection: (collection) => collection,
}

export type VisibilityDeps = {
  accessOf(spaceId: string): SpaceAccess | undefined
  lookup(id: string): ItemRef | undefined
  holding(personId: string): ReadonlySet<string>
}

/** The visibility of one viewer: owners see everything, a person what the rule admits. */
export function visibilityFor(viewer: Viewer, deps: VisibilityDeps): LibraryVisibility {
  if (viewer.role === 'owner') return unrestricted
  const sees = (item: ItemRef) => itemVisible(viewer, item, deps.accessOf)
  const seesId = (id: unknown) => {
    const item = typeof id === 'string' ? deps.lookup(id) : undefined
    return !!item && sees(item)
  }
  const holding = deps.holding(viewer.personId)
  const seesSpace = (spaceId: unknown) => typeof spaceId === 'string' && spaceListed(viewer, spaceId, deps.accessOf, (space) => holding.has(space))
  const keep = (ids: string[] | undefined) => ids?.filter(seesId)
  return {
    restricted: true,
    sees,
    seesId,
    seesSpace,
    spaces: (spaces) => spaces.filter((space) => space.type === 'smart' || seesSpace(space.id)),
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
