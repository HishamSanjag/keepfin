// The status pill in the middle of the top bar (Windows app): shown only while something is not normal (server off, syncing, paused,
// sign in again, removed); it opens the same menu as the picture. The words and when it shows come from the shared core.
import {words as machine} from '../platformWords'
import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {linkPill, PILL_SYNC_DELAY_MS} from '../../shared/core/places'
import {Menu} from '../ui/Menu'
import type {useLinkMenu} from './LinkButton'

/** Syncing shows only after it has run a moment, so a quick pass never flashes the pill. */
function useSlowSync(syncing: boolean): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!syncing) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), PILL_SYNC_DELAY_MS)
    return () => clearTimeout(timer)
  }, [syncing])
  return slow
}

export function StatusPill({menu}: {menu: ReturnType<typeof useLinkMenu>}) {
  const {view, items} = menu
  const slowSync = useSlowSync(view.kind === 'syncing')
  const quiet = view.kind === 'syncing' && !slowSync
  // a narrow bar shows the first words, the narrowest only the dot (the CSS picks by the bar's width)
  const now = quiet ? null : linkPill(view.kind, machine.thisPc, true)
  const nowShort = quiet ? null : linkPill(view.kind, machine.thisPc, false)
  // an open menu keeps its pill until it closes, so a reconnect never pulls the menu away from under the keyboard
  const [open, setOpen] = useState(false)
  const last = useRef({long: now, short: nowShort})
  if (now) last.current = {long: now, short: nowShort}
  const words = now ?? (open ? last.current.long : null)
  const short = now ? nowShort : last.current.short
  // the pill goes while it has focus: focus moves to the picture beside it
  const slot = useRef<HTMLDivElement>(null)
  const refocus = useRef(false)
  if (!words && slot.current?.contains(document.activeElement)) refocus.current = true
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    document.querySelector<HTMLElement>('.app-bar .link-trigger')?.focus()
  })
  // the slot stays so the bar's columns never move; it is empty while all is well
  return (
    <div ref={slot} className="status-slot" role="status" aria-live="polite">
      {words && (
        <Menu
          label={`${words}. Server status`}
          items={items}
          onOpenChange={setOpen}
          trigger={
            <>
              <span className={`link-dot link-dot-${view.tone} status-dot`} aria-hidden="true" />
              <span className="status-words">{words}</span>
              <span className="status-words-short">{short}</span>
            </>
          }
          triggerClassName={`status-pill status-pill-${view.tone}`}
          align="start"
          width={280}
        />
      )}
    </div>
  )
}
