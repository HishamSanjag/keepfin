// The accent colour of Windows or macOS, asked once and again when the window comes back (a person changes it in the system's settings).
import {native, request} from './bridge'

let accent = ''
let started = false
const listeners = new Set<() => void>()

function ask() {
  request<string | null>({op: 'systemAccent'})
    .then((color) => {
      const next = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : ''
      if (next === accent) return
      accent = next
      listeners.forEach((listener) => listener())
    })
    .catch(() => {})
}

/** `#rrggbb`, or empty where the system does not say (a web page, Linux). */
export const systemAccent = () => accent

export function onAccent(listener: () => void) {
  listeners.add(listener)
  if (!started && native) {
    started = true
    ask()
    window.addEventListener('focus', ask)
  }
  return () => {
    listeners.delete(listener)
  }
}
