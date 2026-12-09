// The small player's controls and gestures: drag anywhere on it (it snaps to the nearest corner), resize from the grip, click the picture to expand.
import {useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject} from 'react'
import {flushSync} from 'react-dom'
import {Icon} from '../ui/Icon'
import {MINI_GAP, MINI_MAX, MINI_MIN, clampWidth, nearestCorner, setMiniPlace, type MiniPlace} from './miniPlayer'

type Props = {
  root: RefObject<HTMLDivElement | null>
  place: MiniPlace
  title: string
  playing: boolean
  pip: boolean
  progress: number
  hasNext: boolean
  onToggle: () => void
  onNext: () => void
  onPip: () => void
  onExpand: () => void
  onClose: () => void
}

/** How much the page is zoomed (Settings › Appearance › Size): local pixels are the viewport's divided by it. */
const zoomOf = (el: HTMLElement) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1
const roomFor = (el: HTMLElement) => window.innerWidth / zoomOf(el) - MINI_GAP * 2
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export function MiniChrome({root, place, title, playing, pip, progress, hasNext, onToggle, onNext, onPip, onExpand, onClose}: Props) {
  const drag = useRef<{x: number; y: number; moved: boolean; id: number} | undefined>(undefined)

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, .mini-grip')) return
    drag.current = {x: event.clientX, y: event.clientY, moved: false, id: event.pointerId}
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current
    const el = root.current
    if (!start || !el) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!start.moved && Math.hypot(dx, dy) < 5) return
    start.moved = true
    el.dataset.dragging = ''
    const z = zoomOf(el)
    el.style.transition = 'none'
    el.style.transform = `translate(${dx / z}px, ${dy / z}px)`
  }
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current
    const el = root.current
    drag.current = undefined
    if (!start || !el) return
    event.currentTarget.releasePointerCapture?.(start.id)
    if (!start.moved) return onExpand()
    // let go: the nearest corner takes it, gliding from where it was dropped
    const dropped = el.getBoundingClientRect()
    const corner = nearestCorner(dropped.left + dropped.width / 2, dropped.top + dropped.height / 2, window.innerWidth, window.innerHeight)
    el.style.transform = ''
    flushSync(() => setMiniPlace({corner}))
    const home = el.getBoundingClientRect()
    delete el.dataset.dragging
    if (still()) return void (el.style.transition = '')
    const z = zoomOf(el)
    el.style.transform = `translate(${(dropped.left - home.left) / z}px, ${(dropped.top - home.top) / z}px)`
    void el.offsetWidth
    el.style.transition = ''
    el.style.transform = ''
  }

  // The grip sits on the corner opposite the anchored one: pulling it away from the corner makes the player bigger.
  const grow = place.corner.endsWith('r') ? -1 : 1
  const resizing = useRef<{x: number; width: number; id: number} | undefined>(undefined)
  const gripDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    resizing.current = {x: event.clientX, width: place.width, id: event.pointerId}
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const gripMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = resizing.current
    const el = root.current
    if (!start || !el) return
    setMiniPlace({width: clampWidth(start.width + (grow * (event.clientX - start.x)) / zoomOf(el), roomFor(el))})
  }
  const gripUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizing.current) event.currentTarget.releasePointerCapture?.(resizing.current.id)
    resizing.current = undefined
  }
  const gripKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = event.shiftKey ? 64 : 16
    const sign = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!sign) return
    event.preventDefault()
    event.stopPropagation()
    const el = root.current
    setMiniPlace({width: clampWidth(place.width + sign * grow * by, el ? roomFor(el) : Infinity)})
  }

  return (
    <div className="mini-layer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => ((drag.current = undefined), root.current?.style.removeProperty('transform'))}>
      {pip && (
        <div className="mini-pip" role="status">
          <Icon name="pip" size={22} />
          <span>Playing in picture-in-picture</span>
        </div>
      )}
      <div className="mini-top">
        <strong title={title}>{title}</strong>
      </div>
      <div className="mini-bar">
        <button type="button" className="mini-btn" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={onToggle}>
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        {hasNext && (
          <button type="button" className="mini-btn" aria-label="Next video" title="Next video" onClick={onNext}>
            <Icon name="skipNext" size={18} />
          </button>
        )}
        <span className="mini-spacer" />
        <button type="button" className="mini-btn" aria-label={pip ? 'Leave picture-in-picture' : 'Picture-in-picture'} title={pip ? 'Leave picture-in-picture' : 'Picture-in-picture'} aria-pressed={pip} onClick={onPip}>
          <Icon name="pip" size={18} />
        </button>
        <button type="button" className="mini-btn" aria-label="Expand" title="Expand" onClick={onExpand}>
          <Icon name="fullscreen" size={18} />
        </button>
        <button type="button" className="mini-btn" aria-label="Close video" title="Close video" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="mini-progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <i style={{width: `${Math.min(1, Math.max(0, progress)) * 100}%`}} />
      </div>
      <div
        className="mini-grip"
        data-corner={place.corner}
        role="slider"
        tabIndex={0}
        aria-label="Resize mini player"
        aria-orientation="horizontal"
        aria-valuemin={MINI_MIN}
        aria-valuemax={MINI_MAX}
        aria-valuenow={place.width}
        aria-valuetext={`${place.width} pixels wide`}
        onPointerDown={gripDown}
        onPointerMove={gripMove}
        onPointerUp={gripUp}
        onPointerCancel={gripUp}
        onKeyDown={gripKey}
      />
    </div>
  )
}
