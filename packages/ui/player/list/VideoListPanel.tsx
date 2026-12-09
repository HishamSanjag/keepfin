// Style A: a see-through panel over the right side of the picture. The control bar stays full width under it.
import {useEffect, useRef, type KeyboardEvent, type PointerEvent} from 'react'
import {IconButton} from '../../ui/controls'
import {PANEL_MIN, setVideoPref, useVideoPrefs} from '../videoPrefs'
import {clampPanelWidth, maxPanelWidth} from './panelSize'
import {VideoListRow} from './VideoListRow'
import type {ListSection} from './videoListData'

const playerWidth = (from: HTMLElement | null) => (from?.closest('.video-view') as HTMLElement | null)?.clientWidth || window.innerWidth

function ResizeHandle({host}: {host: React.RefObject<HTMLElement | null>}) {
  const {panelWidth} = useVideoPrefs()
  const drag = useRef<{x: number; width: number} | null>(null)
  const set = (width: number) => setVideoPref('panelWidth', clampPanelWidth(width, playerWidth(host.current)))
  const onMove = (event: PointerEvent<HTMLDivElement>) => drag.current && set(drag.current.width + (drag.current.x - event.clientX))
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16
    // the panel grows toward the left, so Left widens it
    if (event.key === 'ArrowLeft') set(panelWidth + step)
    else if (event.key === 'ArrowRight') set(panelWidth - step)
    else return
    event.preventDefault()
  }
  return (
    <div
      className="vl-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize video list"
      aria-valuemin={PANEL_MIN}
      aria-valuemax={maxPanelWidth(playerWidth(host.current))}
      aria-valuenow={panelWidth}
      tabIndex={0}
      title="Drag to resize"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {x: event.clientX, width: panelWidth}
      }}
      onPointerMove={onMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKey}
    />
  )
}

export function VideoListPanel({sections, empty, onPick, onClose}: {sections: ListSection[]; empty?: string; onPick: (id: string) => void; onClose: () => void}) {
  const {panelWidth} = useVideoPrefs()
  const host = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // the playing video is brought into view when the panel opens
  useEffect(() => {
    body.current?.querySelector('.is-now')?.scrollIntoView({block: 'center'})
  }, [])
  // a saved width that no longer fits a smaller window is shown narrower
  const shown = clampPanelWidth(panelWidth, playerWidth(host.current))
  return (
    <aside ref={host} className="video-list vl-panel" aria-label="Video list" style={{width: shown}}>
      <ResizeHandle host={host} />
      <header>
        <strong>Video list</strong>
        <IconButton icon="close" size="sm" label="Close video list (V)" onClick={onClose} />
      </header>
      <div className="vl-body" ref={body}>
        {empty && <p className="vl-empty">{empty}</p>}
        {sections.map((section) => (
          <section key={section.key} aria-label={section.title}>
            <h4>{section.title}</h4>
            {section.entries.map((entry) => (
              <VideoListRow key={entry.id} entry={entry} onPick={onPick} form="row" />
            ))}
          </section>
        ))}
      </div>
    </aside>
  )
}
