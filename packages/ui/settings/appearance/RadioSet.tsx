import {useRef, type CSSProperties, type KeyboardEvent, type ReactNode} from 'react'

export type RadioItem<T extends string> = {id: T; name?: string; title?: string; className?: string; style?: CSSProperties; content?: ReactNode}

/** A radiogroup of free-form tiles or swatches: one tab stop, the arrows move and choose. */
export function RadioSet<T extends string>({label, className, value, items, onChoose}: {label: string; className: string; value: string; items: RadioItem<T>[]; onChoose: (id: T) => void}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const stop = Math.max(0, items.findIndex((item) => item.id === value))
  function key(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = (index + step + items.length) % items.length
    refs.current[next]?.focus()
    onChoose(items[next].id)
  }
  return (
    <div className={className} role="radiogroup" aria-label={label}>
      {items.map((item, index) => (
        <button
          key={item.id}
          ref={(element) => {
            refs.current[index] = element
          }}
          type="button"
          role="radio"
          aria-checked={item.id === value}
          aria-label={item.name}
          title={item.title}
          tabIndex={index === stop ? 0 : -1}
          className={item.className}
          style={item.style}
          onClick={() => onChoose(item.id)}
          onKeyDown={(event) => key(event, index)}
        >
          {item.content}
        </button>
      ))}
    </div>
  )
}
