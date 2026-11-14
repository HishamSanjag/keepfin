// The phone layout of the web page: only on Keepfin Server, below 700 px wide. The desktop app (560 px minimum window) never gets it.
import {useSyncExternalStore} from 'react'
import {serverMode} from '../bridge'

const query = '(max-width: 700px)'
const matches = () => serverMode && typeof matchMedia === 'function' && matchMedia(query).matches

// The root attribute lets every style (dialogs and menus are drawn outside the app grid) switch layout.
function apply() {
  if (matches()) document.documentElement.dataset.phone = ''
  else delete document.documentElement.dataset.phone
}
if (serverMode && typeof matchMedia === 'function') {
  apply()
  matchMedia(query).addEventListener('change', apply)
}

export function usePhone() {
  return useSyncExternalStore(
    (listener) => {
      if (typeof matchMedia !== 'function') return () => {}
      const list = matchMedia(query)
      list.addEventListener('change', listener)
      return () => list.removeEventListener('change', listener)
    },
    matches,
  )
}
