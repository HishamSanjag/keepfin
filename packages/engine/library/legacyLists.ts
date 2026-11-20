// A server from before libraries were split kept each person's own playlists in their state file. They move into the person's own
// library, once; the state file forgets them only after the library has them.
import type {Collection} from '../../shared/library.js'
import type {LibraryIndex} from './index.js'
import type {PersonStateLike} from './personView.js'

export type LegacyListDeps = {
  index: LibraryIndex
  /** The people who have a library here. */
  people(): string[]
  stateOf(personId: string): PersonStateLike
  /** A space the person owns, for a playlist that names none. */
  spaceOf(personId: string): string | undefined
  /** The playlist goes into the person's library (their part keeps it). */
  adopt(personId: string, listId: string): void
  nameOf?(personId: string): string | undefined
  log?(level: 'info' | 'warn' | 'error', area: 'library', line: string): void
}

/** Returns how many playlists moved. */
export async function moveLegacyPlaylists(deps: LegacyListDeps): Promise<number> {
  let moved = 0
  for (const personId of deps.people()) {
    const state = deps.stateOf(personId)
    const lists = state.playlists()
    if (!lists.length) continue
    const done: string[] = []
    for (const list of lists) {
      try {
        // entries for items of other people's libraries stay: the index names every item it can see
        if (!deps.index.collectionList().some((one) => one.id === list.id)) deps.index.restoreCollection({...list, space: list.space || deps.spaceOf(personId) || 'music'} as Collection)
        deps.adopt(personId, list.id)
        done.push(list.id)
      } catch (error) {
        deps.log?.('warn', 'library', `a playlist of "${deps.nameOf?.(personId) ?? personId}" could not move into their library: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (!done.length) continue
    // the library has them before the state file lets go
    await deps.index.flush()
    for (const id of done) state.deletePlaylist(id)
    state.flush?.()
    moved += done.length
    deps.log?.('info', 'library', `${done.length} playlists of "${deps.nameOf?.(personId) ?? personId}" moved into their own library`)
  }
  return moved
}
