// "Keep on this PC" for a whole space or playlist, as the phone offers it in the same menus: only while the server keeps files here
// (connected and not paused); the words are the core's.
import {words} from '../platformWords'
import {keepOn, stopKeeping} from '../../shared/core/places'
import {messageOf} from '../bridge'
import {setAlwaysOnThisPc, useServerLink} from '../serverLink'
import {toast} from '../toasts'
import type {MenuItem} from '../ui/Menu'

const DEVICE = words.thisPc

/** Builds the menu entry that keeps a space's or a playlist's files on this PC (or stops); none while no server keeps files here. */
export function useKeepEntry(): (kind: 'space' | 'playlist', id: string) => MenuItem[] {
  const keep = useServerLink().state?.keep
  return (kind, id) => {
    if (!keep) return []
    const kept = (kind === 'space' ? keep.always.spaces : keep.always.playlists).some((entry) => entry.id === id)
    const run = () => void setAlwaysOnThisPc(kind, id, !kept).catch((error) => toast({tone: 'error', message: messageOf(error)}))
    return [{label: kept ? stopKeeping(DEVICE) : keepOn(DEVICE), icon: 'pin', onSelect: run}]
  }
}
