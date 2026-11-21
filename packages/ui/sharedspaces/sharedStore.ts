// What the screens ask of the engine about spaces other people share (server mode, Windows app). The engine owns the copy and the files.
import type {SharedItemsPage, SharedState} from '../../shared/serverMode'
import {request} from '../bridge'
import {toast} from '../toasts'
import {registerShared, setSharedFavorite, sharedItem} from './registry'

const words = (error: unknown) => (error instanceof Error ? error.message : 'That did not work.')

/** Every item of one space (read in pages from the engine's copy), registered so rows and the player can find them. Returns the items in order. */
export async function loadSharedSpace(spaceId: string) {
  const out = []
  let after: string | undefined
  for (;;) {
    const page = await request<SharedItemsPage>({op: 'serverSharedItems', server: {shared: {spaceId, after, limit: 1000}}})
    out.push(...registerShared(page.items, spaceId, page.online))
    if (!page.next) return {items: out, online: page.online}
    after = page.next
  }
}

export const setSharedKept = (spaceId: string, on: boolean) => request<SharedState>({op: 'serverSharedKeep', server: {shared: {spaceId, on}}}).catch((error) => void toast({tone: 'error', message: words(error)}))

export async function toggleSharedFavorite(id: string) {
  const on = !sharedItem(id)?.favorite
  try {
    await request<SharedState>({op: 'serverSharedFavorite', server: {shared: {itemId: id, on}}})
    setSharedFavorite(id, on)
    toast({tone: 'info', message: on ? 'Added to favorites' : 'Removed from favorites'})
  } catch (error) {
    toast({tone: 'error', message: words(error)})
  }
}

export async function addSharedToPlaylist(itemId: string, playlistId: string, name: string) {
  try {
    await request<SharedState>({op: 'serverSharedAddToPlaylist', server: {shared: {itemId, playlistId}}})
    toast({tone: 'info', message: `Added to ${name}`})
  } catch (error) {
    toast({tone: 'error', message: words(error)})
  }
}
