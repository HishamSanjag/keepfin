// Home: "Made from your listening", mix cards built from what the person plays. What a mix holds is the shared core logic
// (packages/shared/core/home.ts). The new-releases card of Home lives in Follow.tsx.
import type {ItemSize, SectionStyle} from '../../shared/core/pages'
import type {Mix} from '../../shared/core/home'
import {Section} from '../media/Section'
import {Icon} from '../ui/Icon'
import {OpenCard, OpenRow, sectionCell} from './cells'
import {getLibItem} from './libStore'
import {coversOf} from './model'

const covers = (mix: Mix) => coversOf(mix.ids.map(getLibItem))

function NothingPlayed({hasSongs}: {hasSongs: boolean}) {
  return (
    <div className="home-hint" role="note">
      <span className="home-hint-icon">
        <Icon name="music" size={18} />
      </span>
      <div>
        <div className="home-hint-title">Nothing played yet</div>
        <p className="muted small">
          {hasSongs
            ? 'Play a few songs and Keepfin builds On repeat, Forgotten favourites and more from what you play. It all stays on this computer.'
            : 'Keep some music and play it: Keepfin builds On repeat, Forgotten favourites and more from what you play. It all stays on this computer.'}
        </p>
      </div>
    </div>
  )
}

export function MixSection({mixes, style, size, onOpen, onSeeAll, hasSongs}: {mixes: Mix[]; style: SectionStyle; size: ItemSize; onOpen: (mix: Mix) => void; onSeeAll: () => void; hasSongs: boolean}) {
  return (
    <Section
      id="mixes"
      title="Made from your listening"
      blurb={mixes.length > 0 ? 'Mixes update as you play' : undefined}
      kind="mix"
      style={style}
      size={size}
      items={mixes}
      itemKey={(mix) => mix.id}
      onSeeAll={onSeeAll}
      seeAllLabel="See all mixes made from your listening"
      empty={<NothingPlayed hasSongs={hasSongs} />}
      renderItem={(mix, index, shape) => {
        const entry = {state: sectionCell(index), title: mix.title, sub: mix.blurb, art: covers(mix), icon: 'music', label: `${mix.title}. ${mix.blurb}`, onOpen: () => onOpen(mix)}
        return shape === 'row' || shape === 'line' ? <OpenRow {...entry} line={shape === 'line'} /> : <OpenCard {...entry} kind={shape === 'tile' ? 'tile' : 'mix'} badge="MIX" />
      }}
    />
  )
}
