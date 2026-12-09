// One video of the list, as a row (side panel) or a card (bottom shelf). The thumbnail is the library's own cover component.
import {memo} from 'react'
import {clock} from '../../../shared/core/playback'
import {Art} from '../../library/Art'
import {stateWords, type ListEntry} from './videoListData'

function Thumb({entry}: {entry: ListEntry}) {
  return (
    <span className="vl-thumb">
      <Art id={entry.id} hasArt={entry.hasArt} kind="video" label={entry.title} space={entry.space} size={20} />
      {entry.duration ? <em>{clock(entry.duration)}</em> : null}
      {entry.progress > 0 && <u style={{width: `${Math.round(entry.progress * 100)}%`}} aria-hidden="true" />}
    </span>
  )
}

const words = (entry: ListEntry) => stateWords(entry.state) || entry.note || (entry.progress > 0 ? `${Math.round(entry.progress * 100)} % watched` : '')

export const VideoListRow = memo(function VideoListRow({entry, onPick, form}: {entry: ListEntry; onPick: (id: string) => void; form: 'row' | 'card'}) {
  const now = entry.state === 'playing'
  return (
    <button type="button" className={`vl-${form}${now ? ' is-now' : ''}`} aria-label={[entry.title, stateWords(entry.state)].filter(Boolean).join(', ')} aria-current={now ? 'true' : undefined} data-video-id={entry.id} onClick={() => !now && onPick(entry.id)}>
      {form === 'row' && <span className="vl-n">{entry.number ?? ''}</span>}
      <Thumb entry={entry} />
      <span className="vl-text">
        <strong title={entry.title}>{entry.title}</strong>
        <span className={entry.state ? `vl-state is-${entry.state}` : undefined}>{words(entry)}</span>
      </span>
    </button>
  )
})
