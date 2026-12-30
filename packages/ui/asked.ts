// What the shell asks of the screens (a notification click, the Mac's menu bar), kept until the screens listen.
import type {PushEvent} from '../shared/contracts'

export type Asked = Extract<PushEvent, {type: 'menu' | 'reveal'}>

let listener: ((event: Asked) => void) | undefined
let waiting: Asked | undefined

export function deliver(event: Asked) {
  if (listener) listener(event)
  else waiting = event
}

/** Listens, taking at once what came before; returns the way to stop. */
export function onAsked(next: (event: Asked) => void) {
  listener = next
  const early = waiting
  waiting = undefined
  if (early) next(early)
  return () => {
    listener = undefined
  }
}
