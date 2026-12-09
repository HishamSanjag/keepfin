// The place actions of the item menu, the same in every state (plan section 6): Keep on this PC, Get it on this PC, Remove from this PC and
// Where is it?. The core decides which are enabled and why a greyed one is greyed; this only does what the person chose.
import {messageOf} from '../bridge'
import {getItemOnThisPc, removeFromThisPc, setAlwaysOnThisPc} from '../serverLink'
import {toast} from '../toasts'
import type {MenuItem} from '../ui/Menu'
import {openDialog} from './dialogState'
import {placesChanged, type ItemPlaceView} from './placeState'

async function attempt(ids: string[], work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    toast({tone: 'error', message: messageOf(error)})
  } finally {
    placesChanged(ids)
  }
}

/** Keep, Get, Remove and Where is it? for one item. [state] is what is known about it (undefined: only Where is it? is offered). */
export function placeMenu(id: string, state: ItemPlaceView | undefined): MenuItem[] {
  const by = (action: string) => state?.actions.find((a) => a.id === action)
  const entry = (action: string, icon: string, run: () => void): MenuItem | undefined => {
    const found = by(action)
    return found ? {label: found.label, icon, disabled: !found.enabled, detail: found.enabled ? undefined : found.reason ?? undefined, onSelect: run} : undefined
  }
  const keep = entry('keep', 'pin', () => void attempt([id], async () => void (await setAlwaysOnThisPc('item', id, !state!.kept))))
  const get = entry('get', 'download', () => void attempt([id], async () => void (await getItemOnThisPc(id))))
  const remove = entry('remove', 'close', () =>
    void attempt([id], async () => {
      const result = await removeFromThisPc([id])
      if (result.files) toast({tone: 'success', message: 'Removed from this PC. It is still in your library.'})
      else toast({tone: 'info', message: result.refused[0]?.reason ?? 'It stays on this PC.'})
    }),
  )
  const where: MenuItem = {label: 'Where is it?', icon: 'info', onSelect: () => openDialog({type: 'where', id})}
  return [keep, get, remove, where].filter((item): item is MenuItem => !!item)
}
