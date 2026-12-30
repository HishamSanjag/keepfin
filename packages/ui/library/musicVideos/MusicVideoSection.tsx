// "Music videos": a section of cards that shows only when some song has a video; See all opens the list where the page can.
import {musicVideoWords, type MusicVideoRow} from '../../../shared/library'
import type {ItemSize, SectionStyle} from '../../../shared/core/pages'
import {formatDuration} from '../../format'
import {Section} from '../../media/Section'
import {openMusicVideo} from '../../player/play'
import {Menu} from '../../ui/Menu'
import {OpenCard, OpenRow, sectionCell} from '../cells'
import {getLibItem} from '../libStore'
import {musicVideoMenu} from './actions'
import {useRowMenu} from './cells'

export function MusicVideoSection({rows, style, size, onSeeAll}: {rows: readonly MusicVideoRow[]; style?: SectionStyle; size?: ItemSize; onSeeAll?: () => void}) {
  const {openMenu, menuNode} = useRowMenu()
  return (
    <>
      <Section
        id="music-videos"
        title={musicVideoWords.shelf}
        kind="square"
        style={style}
        size={size}
        items={rows}
        itemKey={(row) => row.id}
        onSeeAll={onSeeAll}
        seeAllLabel={`${musicVideoWords.seeAll} ${musicVideoWords.shelf}`}
        renderItem={(row, index, shape) => {
          const entry = {
            state: sectionCell(index),
            title: row.title,
            sub: row.artist,
            art: getLibItem(row.itemId)?.hasArt ? [row.itemId] : [],
            icon: 'video',
            label: `${row.title}, ${musicVideoWords.label}`,
            onOpen: () => openMusicVideo(row.itemId),
            menu: () => <Menu label={`More actions for ${row.title}`} items={musicVideoMenu(row)} tabbable={false} />,
          }
          const length = row.duration ? formatDuration(row.duration) : undefined
          return shape === 'row' || shape === 'line' ? (
            <OpenRow {...entry} line={shape === 'line'} detail={length} />
          ) : (
            <OpenCard {...entry} kind={shape === 'tile' ? 'tile' : 'square'} play tag={musicVideoWords.label} badge={length} onContextMenu={(at) => openMenu(row, at)} />
          )
        }}
      />
      {menuNode}
    </>
  )
}
