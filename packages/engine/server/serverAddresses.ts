// Several addresses for one server (home network, Tailscale, a name): the one that answers first wins; the last good one is tried first.
import {setTimeout as delay} from 'node:timers/promises'
import type {ServerClient} from './serverClient.js'

export interface PickOptions {
  /** The address that answered last time: asked first. */
  last?: string
  /** The server this device joined: an address that answers as another server does not count. */
  serverId?: string
  timeoutMs?: number
  /** Each later address starts this much after the one before it, so a live first address is not raced. */
  staggerMs?: number
  signal?: AbortSignal
}

/** The address to use now. Throws when none of them answers as the joined server within the time. */
export async function pickAddress(client: Pick<ServerClient, 'probe'>, addresses: string[], options: PickOptions = {}): Promise<string> {
  const order = options.last && addresses.includes(options.last) ? [options.last, ...addresses.filter((a) => a !== options.last)] : addresses
  const timeoutMs = options.timeoutMs ?? 5000
  const stagger = options.staggerMs ?? 300
  const stop = new AbortController()
  const abort = () => stop.abort()
  options.signal?.addEventListener('abort', abort, {once: true})
  try {
    return await new Promise<string>((resolve, reject) => {
      let left = order.length
      const failed = () => --left === 0 && reject(new Error(order.length > 1 ? 'None of the server addresses answers right now.' : 'The server could not be reached.'))
      order.forEach((url, index) => {
        void (async () => {
          if (index) await delay(index * stagger, undefined, {signal: stop.signal}).catch(() => undefined)
          if (stop.signal.aborted) return void failed()
          const id = await client.probe(url, timeoutMs, stop.signal).catch((error) => (reject(error), undefined))
          if (id !== undefined && (!options.serverId || id === options.serverId)) resolve(url)
          else failed()
        })()
      })
    })
  } finally {
    stop.abort()
    options.signal?.removeEventListener('abort', abort)
  }
}
