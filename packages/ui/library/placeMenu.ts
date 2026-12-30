// The place actions of the item menu, the same in every state (plan section 6): Keep on this PC, Get it on this PC, Remove from this PC and
// Where is it?. The core decides which are enabled and why a greyed one is greyed; this only does what the person chose.
import {words} from '../platformWords'
import type {LibraryItem} from '../../shared/library'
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

/** Keep, Get, Remove and (for one item) Where is it?. An action acts on every item it is enabled for; [stateOf] says what is known of each. */
export function placeMenu(items: LibraryItem[], stateOf: (item: LibraryItem) => ItemPlaceView | undefined): MenuItem[] {
  const states = items.map((item) => ({id: item.id, state: stateOf(item)}))
  const entry = (action: string, icon: string, run: (ids: string[], label: string) => void): MenuItem | undefined => {
    const found = states.flatMap(({id, state}) => state?.actions.filter((a) => a.id === action).map((a) => ({...a, item: id})) ?? [])
    const enabled = found.filter((a) => a.enabled)
    // some kept and some not: Keep, so that one choice covers them all
    const first = enabled.find((a) => !a.label.startsWith('Stop')) ?? enabled[0] ?? found[0]
    if (!first) return
    const ids = enabled.map((a) => a.item)
    const label = items.length > 1 && action === 'get' ? first.label.replace('Get it ', 'Get them ') : first.label
    return {label, icon, disabled: !first.enabled, detail: first.enabled ? undefined : first.reason ?? undefined, onSelect: () => run(ids, first.label)}
  }
  const keep = entry('keep', 'pin', (ids, label) =>
    void attempt(ids, async () => {
      // the words chosen decide the way: Keep for those not kept yet, Stop keeping for those that are
      const on = !label.startsWith('Stop')
      for (const {id, state} of states) if (ids.includes(id) && state!.kept !== on) await setAlwaysOnThisPc('item', id, on)
    }),
  )
  const get = entry('get', 'download', (ids) => void attempt(ids, async () => {
    for (const id of ids) await getItemOnThisPc(id)
  }))
  const remove = entry('remove', 'close', (ids) =>
    void attempt(ids, async () => {
      const result = await removeFromThisPc(ids)
      if (result.files) toast({tone: 'success', message: ids.length > 1 ? `Removed from ${words.thisPc}. They are still in your library.` : `Removed from ${words.thisPc}. It is still in your library.`})
      else toast({tone: 'info', message: result.refused[0]?.reason ?? (ids.length > 1 ? `They stay on ${words.thisPc}.` : `It stays on ${words.thisPc}.`)})
    }),
  )
  const where: MenuItem | undefined = items.length === 1 ? {label: 'Where is it?', icon: 'info', onSelect: () => openDialog({type: 'where', id: items[0].id})} : undefined
  return [keep, get, remove, where].filter((item): item is MenuItem => !!item)
}
