// Style B: a shelf of large cards rising from the bottom over the picture, above the control bar. Tabs pick the section.
import {useEffect, useRef, useState} from 'react'
import {IconButton} from '../../ui/controls'
import {VideoListRow} from './VideoListRow'
import type {ListSection} from './videoListData'

export function VideoListShelf({sections, empty, onPick, onClose}: {sections: ListSection[]; empty?: string; onPick: (id: string) => void; onClose: () => void}) {
  const [tab, setTab] = useState(sections[0]?.key)
  const row = useRef<HTMLDivElement>(null)
  const shown = sections.find((section) => section.key === tab) ?? sections[0]
  useEffect(() => {
    row.current?.querySelector('.is-now')?.scrollIntoView({inline: 'center', block: 'nearest'})
  }, [shown?.key])
  const scroll = (dir: 1 | -1) => row.current?.scrollBy({left: dir * row.current.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'})
  return (
    <section className="video-list vl-shelf" aria-label="Video list">
      <header>
        <div className="vl-tabs" role="tablist" aria-label="Video list sections">
          {sections.map((section) => (
            <button key={section.key} type="button" role="tab" aria-selected={section.key === shown?.key} className={section.key === shown?.key ? 'is-sel' : undefined} onClick={() => setTab(section.key)}>
              {section.title}
            </button>
          ))}
        </div>
        <IconButton icon="chevronLeft" size="sm" label="Scroll the list back" onClick={() => scroll(-1)} />
        <IconButton icon="chevronRight" size="sm" label="Scroll the list forward" onClick={() => scroll(1)} />
        <IconButton icon="close" size="sm" label="Close video list (V)" onClick={onClose} />
      </header>
      <div className="vl-cards" ref={row} role="tabpanel">
        {empty && <p className="vl-empty">{empty}</p>}
        {shown?.entries.map((entry) => (
          <VideoListRow key={entry.id} entry={entry} onPick={onPick} form="card" />
        ))}
      </div>
    </section>
  )
}
