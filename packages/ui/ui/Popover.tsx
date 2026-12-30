// A small window hanging from its button, for controls that stay open while they are used (the View menu). Actions belong in a Menu.
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {createPortal} from 'react-dom'

type Place = {left: number; top?: number; bottom?: number; maxHeight: number}

export function Popover({
  label,
  trigger,
  triggerClassName = '',
  width = 288,
  children,
}: {
  label: string
  trigger: ReactNode
  triggerClassName?: string
  width?: number
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<Place>()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  useLayoutEffect(() => {
    if (!open) return setPlace(undefined)
    const put = () => {
      const rect = button.current?.getBoundingClientRect()
      if (!rect) return
      const zoom = Number(getComputedStyle(document.documentElement).zoom) || 1
      const wide = window.innerWidth / zoom
      const high = window.innerHeight / zoom
      const below = high - rect.bottom / zoom - 14
      const above = rect.top / zoom - 14
      const up = below < 300 && above > below
      setPlace({
        left: Math.max(8, Math.min(rect.right / zoom - width, wide - width - 8)),
        ...(up ? {bottom: high - rect.top / zoom + 6} : {top: rect.bottom / zoom + 6}),
        maxHeight: up ? above : below,
      })
    }
    put()
    window.addEventListener('resize', put)
    return () => window.removeEventListener('resize', put)
  }, [open, width])

  useEffect(() => {
    if (!place) return
    if (!panel.current?.contains(document.activeElement)) panel.current?.querySelector<HTMLElement>('button:not(:disabled), input, select')?.focus()
  }, [!!place])
  // a button that disables itself when pressed (Reset) would take the keyboard out of the panel with it
  useEffect(() => {
    const active = document.activeElement
    if (place && (active === document.body || (panel.current?.contains(active) && active?.matches(':disabled')))) panel.current?.focus({preventScroll: true})
  })
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close(false)
    }
    window.addEventListener('mousedown', outside)
    return () => window.removeEventListener('mousedown', outside)
  }, [open])

  return (
    <>
      <button ref={button} type="button" className={`${triggerClassName}${open ? ' is-open' : ''}`} aria-label={label} aria-haspopup="dialog" aria-expanded={open} title={label} onClick={() => (open ? close() : setOpen(true))}>
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="popover"
            role="dialog"
            tabIndex={-1}
            aria-label={label}
            style={{width, ...place, visibility: place ? 'visible' : 'hidden'}}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.stopPropagation()
              event.preventDefault()
              close()
            }}
          >
            {typeof children === 'function' ? children(close) : children}
          </div>,
          button.current?.closest('dialog[open]') || document.getElementById('root') || document.body,
        )}
    </>
  )
}
