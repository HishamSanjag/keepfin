import {useLayoutEffect, useState, type RefObject} from 'react'

/** The inner width in CSS px of an element, or of the one `inside` it that a selector names, kept up to date; 0 until it is on the page. */
export function useElementWidth(ref: RefObject<HTMLElement | null>, inside?: string): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = inside ? ref.current?.querySelector<HTMLElement>(inside) : ref.current
    if (!el) return
    const read = () => {
      const {paddingLeft, paddingRight} = getComputedStyle(el)
      setWidth(el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, inside])
  return width
}
