import {useCallback, useEffect, useRef, useState} from 'react'
import {setScale} from '../../appearance'
import {Button} from '../../ui/controls'

/**
 * Interface size. Applying the size while dragging rescales the page, slider included, so the thumb would slide away
 * from the pointer and the value would jump. While the pointer drags, only the number previews the size; it is applied
 * when the pointer is released. Keyboard steps (arrows, Home/End) apply at once.
 */
export function ScaleControl({scale}: {scale: number}) {
  const [draft, setDraft] = useState<number | null>(null)
  // idle: keyboard steps apply at once. drag: only the number previews. settle: the release is still being handled by
  // the browser; any value it reports now was read from a slider that is about to move, so it is ignored.
  const phase = useRef<'idle' | 'drag' | 'settle'>('idle')
  const pending = useRef<number | null>(null)
  const applyTimer = useRef<number | undefined>(undefined)
  const idleTimer = useRef<number | undefined>(undefined)
  const shown = draft ?? scale
  const apply = useCallback(() => {
    window.clearTimeout(applyTimer.current)
    applyTimer.current = undefined
    const next = pending.current
    pending.current = null
    if (next !== null) setScale(next)
    setDraft(null)
  }, [])
  const release = useCallback(() => {
    if (phase.current !== 'drag') return
    phase.current = 'settle'
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', release)
    // Apply after the browser has finished the release (its own last value update comes from the same pointer event).
    applyTimer.current = window.setTimeout(() => {
      apply()
      // Let the rescaled layout settle before pointer values count again. A timer, not animation frames: frames pause
      // while the window is hidden, which would leave the slider ignoring every change.
      idleTimer.current = window.setTimeout(() => (phase.current = 'idle'), 120)
    }, 0)
  }, [apply])
  useEffect(
    () => () => {
      window.clearTimeout(applyTimer.current)
      window.clearTimeout(idleTimer.current)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    },
    [release],
  )
  return (
    <div className="scale-control">
      <input
        type="range"
        min={80}
        max={140}
        step={5}
        value={shown}
        aria-label="Interface size"
        aria-valuetext={`${shown}%`}
        onKeyDown={() => {
          // Only the pointer's late value is ignored while settling; a key press ends the settling at once.
          if (phase.current !== 'settle') return
          if (applyTimer.current !== undefined) apply()
          window.clearTimeout(idleTimer.current)
          phase.current = 'idle'
        }}
        onPointerDown={(event) => {
          if (phase.current === 'settle') return
          phase.current = 'drag'
          pending.current = null
          // Keep the pointer on the slider so the release always arrives, even outside it.
          event.currentTarget.setPointerCapture?.(event.pointerId)
          window.addEventListener('pointerup', release)
          window.addEventListener('pointercancel', release)
        }}
        onChange={(event) => {
          const value = Number(event.target.value)
          if (phase.current === 'settle') return
          if (phase.current === 'drag') {
            pending.current = value
            setDraft(value)
          } else setScale(value)
        }}
      />
      <span className="tabular scale-value">{shown}%</span>
      <Button size="sm" variant="ghost" disabled={shown === 100} onClick={() => setScale(100)}>
        Reset size
      </Button>
    </div>
  )
}

