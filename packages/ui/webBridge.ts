// In a browser served by Keepfin Server there is no preload: this installs the same window.keepfin over HTTP and a WebSocket.
// Import it before anything that reads window.keepfin (bridge.ts reads it at load).
import type {PushEvent, Request} from '../shared/contracts'

const served = typeof document !== 'undefined' && !!document.querySelector('meta[name="keepfin-server"]')

if (served && !window.keepfin) {
  const listeners = new Set<(event: PushEvent) => void>()
  let socket: WebSocket | undefined
  let delay = 1000
  let timer: ReturnType<typeof setTimeout> | undefined

  let dropped = false

  const send = async (request: Request) => {
    const response = await fetch('/api/v1/request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({request}),
    })
    const body = await response.json().catch(() => ({}))
    if (response.status === 401) {
      location.href = '/signin'
      throw new Error('Sign in first.')
    }
    if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'The server could not do that.')
    return body.result
  }
  const emit = (event: PushEvent) => {
    for (const listener of [...listeners]) listener(event)
  }
  // what was pushed while the socket was down is lost: ask for it all again
  const catchUp = () => {
    void send({op: 'state'})
      .then((snapshot) => emit({type: 'snapshot', snapshot}))
      .catch(() => {})
    void send({op: 'libraryResync'})
      .then((library) => {
        // a big library follows as pushed batches instead
        if (library && Array.isArray(library.items)) emit({type: 'library', library})
      })
      .catch(() => {})
  }

  const connect = () => {
    timer = undefined
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/events`
    const ws = new WebSocket(url)
    socket = ws
    ws.onopen = () => {
      delay = 1000
      if (dropped) catchUp()
      dropped = false
    }
    ws.onmessage = (message) => {
      let event: PushEvent
      try {
        event = JSON.parse(String(message.data))
      } catch {
        return
      }
      emit(event)
    }
    ws.onclose = () => {
      socket = undefined
      dropped = true
      if (listeners.size === 0 || timer) return
      timer = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 15000)
    }
  }

  window.__KEEPFIN_MEDIA_BASE = '/media/v1'
  window.keepfin = {
    server: true,
    request: send,
    onPush(callback) {
      listeners.add(callback)
      if (!socket && !timer) connect()
      return () => {
        listeners.delete(callback)
        if (listeners.size === 0) {
          if (timer) clearTimeout(timer)
          timer = undefined
          socket?.close()
          socket = undefined
        }
      }
    },
  }
}
