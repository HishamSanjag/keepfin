// What the items of one list share: the selection, what plays when one is clicked, and the menu.
import {createContext, useContext, type MouseEvent} from 'react'

export type CollectionApi = {
  selecting: boolean
  selected: ReadonlySet<string>
  /** Click on an item: plays it (or toggles selection in select mode). */
  activate: (id: string, index: number, event: MouseEvent | {shiftKey: boolean; ctrlKey: boolean; metaKey: boolean}) => void
  menuAt: (id: string, at: {x: number; y: number}) => void
  /** Ids that move with a drag out of the window (the selection, when the item is part of it). */
  dragIds: (id: string) => string[]
  /** Items that left the source collection and stay here: shown dimmed with a note. */
  removed?: ReadonlySet<string>
}
export const CollectionContext = createContext<CollectionApi | null>(null)
export const useCollectionApi = () => useContext(CollectionContext)!
