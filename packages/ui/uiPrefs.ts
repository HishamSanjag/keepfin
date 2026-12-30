// Where the appearance and layout choices live: in this browser on the desktop, with the signed-in person on a Keepfin Server.
import {serverMode} from './bridge'

const SYNCED_KEYS = new Set([
  'keepfin-theme',
  'keepfin-look',
  'keepfin-scale',
  'keepfin-last-tab',
  'keepfin-rail-collapsed',
  'keepfin-rail-width',
  'keepfin-np-width',
  'keepfin-now-panel',
  'keepfin-sidebar',
  'keepfin-layout-home',
  'keepfin-layout-library',
  'keepfin-card-prefs',
  'keepfin-library-sort',
  'keepfin-library-view',
  'keepfin-home-filter',
  'keepfin-collection-grouped',
  'keepfin-player-layout',
  'keepfin-music-video-on',
])
const SYNCED_PREFIXES = ['keepfin-page', 'keepfin-lib-density', 'keepfin-lib-tab', 'keepfin-lib-view', 'keepfin-lib-sort']
const MAX_VALUE = 4096
const WRITE_DELAY = 500
const LOAD_TIMEOUT = 2000

export const isSynced = (key: string) => SYNCED_KEYS.has(key) || SYNCED_PREFIXES.some((prefix) => key.startsWith(prefix))

type Deps = {
  server: boolean
  storage?: Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'key' | 'length'>>
  fetch?: typeof fetch
}

export function createUiPrefs(deps: Deps) {
  const saved = new Map<string, string>()
  const pending: Record<string, string> = {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const local = () => {
    try {
      return deps.storage ?? localStorage
    } catch {
      return undefined
    }
  }
  const remote = (key: string) => deps.server && isSynced(key)

  function flush(keepalive = false) {
    clearTimeout(timer)
    timer = undefined
    const ui = {...pending}
    for (const key of Object.keys(pending)) delete pending[key]
    if (!Object.keys(ui).length) return
    // A failed save keeps the choice for this page; the next change sends it again.
    void send('/api/v1/prefs', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ui}),
      keepalive,
    }).catch(() => {})
  }

  return {
    getItem(key: string): string | null {
      if (remote(key)) return saved.get(key) ?? null
      try {
        return local()?.getItem(key) ?? null
      } catch {
        return null
      }
    },
    setItem(key: string, value: string) {
      if (remote(key)) {
        if (value.length > MAX_VALUE) return
        saved.set(key, value)
        pending[key] = value
        timer ??= setTimeout(() => flush(), WRITE_DELAY)
        return
      }
      try {
        local()?.setItem(key, value)
      } catch {
        /* Storage can be blocked; the session keeps working without persistence. */
      }
    },
    /** The saved keys that start with `prefix`. */
    keys(prefix: string): string[] {
      if (remote(prefix)) return [...saved.keys()].filter((key) => key.startsWith(prefix))
      const storage = local()
      return Array.from({length: storage?.length ?? 0}, (_, index) => storage?.key?.(index) ?? '').filter((key) => key.startsWith(prefix))
    },
    /** Reads this person's saved choices; call once before the screens read theirs. Never rejects. */
    async load() {
      if (!deps.server) return
      try {
        const response = await Promise.race([
          send('/api/v1/prefs', {credentials: 'same-origin'}),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), LOAD_TIMEOUT)),
        ])
        if (!response.ok) return
        const body = (await response.json()) as {ui?: Record<string, unknown>}
        for (const [key, value] of Object.entries(body.ui ?? {})) if (typeof value === 'string' && isSynced(key)) saved.set(key, value)
      } catch {
        /* Without them the screens start from their defaults. */
      }
    },
    flush: () => flush(true),
  }
}

const prefs = createUiPrefs({server: serverMode})
export const getUiItem = prefs.getItem
export const setUiItem = prefs.setItem
export const uiKeys = prefs.keys
export const loadUiPrefs = prefs.load

if (serverMode && typeof addEventListener === 'function') addEventListener('pagehide', () => prefs.flush())
