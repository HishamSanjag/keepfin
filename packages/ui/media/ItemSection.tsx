// A Section of library items: the items share one selection, context menu and play context.
import type {LibraryItem} from '../../shared/library'
import type {CardKind} from '../../shared/core/layout'
import type {ItemSize, SectionStyle} from '../../shared/core/pages'
import {removeFromContinue} from '../player/play'
import {CollectionContext, FileRow, ItemCard, sectionCell, SongRow} from '../library/cells'
import {useCollectionController} from '../library/controller'
import {isSong} from '../library/libStore'
import {SECTION_LIMIT, Section} from './Section'

type Props = {
  id: string
  title: string
  count?: number
  blurb?: string
  kind: CardKind
  items: LibraryItem[]
  style?: SectionStyle
  size?: ItemSize
  onSeeAll?: () => void
  /** The items are things to pick up again: they show the time left and a ✕ that takes them off. */
  resume?: boolean
}

export function ItemSection({items, resume, ...section}: Props) {
  const shown = items.slice(0, SECTION_LIMIT)
  const controller = useCollectionController(shown)
  return (
    <CollectionContext.Provider value={controller.api}>
      <Section
        {...section}
        items={shown}
        itemKey={(item) => item.id}
        renderItem={(item, index, shape) => {
          const state = sectionCell(index)
          if (shape === 'row' || shape === 'line') return isSong(item) ? <SongRow id={item.id} state={state} lead={false} line={shape === 'line'} /> : <FileRow id={item.id} state={state} line={shape === 'line'} />
          return <ItemCard id={item.id} kind={shape === 'tile' ? 'tile' : section.kind} state={state} resume={resume ? {onRemove: () => removeFromContinue(item)} : undefined} />
        }}
      />
      {controller.menuNode}
    </CollectionContext.Provider>
  )
}
