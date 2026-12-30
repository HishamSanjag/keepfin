// The thin strip beside a long list: letters for a list by name, months or years for one by date. A click or a drag along it goes there.
import {useRef, type PointerEvent} from 'react'

export type Jump = {label: string; index: number; short?: string}

export function JumpStrip({jumps, at, onJump}: {jumps: readonly Jump[]; at: number; onJump: (index: number) => void}) {
  const strip = useRef<HTMLDivElement>(null)
  const held = useRef(false)
  let now = 0
  jumps.forEach((jump, index) => {
    if (jump.index <= at) now = index
  })
  const go = (event: PointerEvent) => {
    const box = strip.current!.getBoundingClientRect()
    const place = Math.max(0, Math.min(jumps.length - 1, Math.floor(((event.clientY - box.top) / box.height) * jumps.length)))
    onJump(jumps[place].index)
  }
  return (
    <div
      ref={strip}
      className="jump-strip"
      role="slider"
      tabIndex={0}
      aria-label="Jump in the list"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={jumps.length - 1}
      aria-valuenow={now}
      aria-valuetext={jumps[now].label}
      onPointerDown={(event) => {
        held.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        go(event)
      }}
      onPointerMove={(event) => held.current && go(event)}
      onPointerUp={() => (held.current = false)}
      onPointerCancel={() => (held.current = false)}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
        if (!step) return
        event.preventDefault()
        event.stopPropagation()
        onJump(jumps[Math.max(0, Math.min(jumps.length - 1, now + step))].index)
      }}
    >
      {jumps.map((jump, index) => (
        <span key={`${jump.label}${jump.index}`} className={index === now ? 'on' : undefined} title={jump.label}>
          {jump.short ?? jump.label}
        </span>
      ))}
    </div>
  )
}
