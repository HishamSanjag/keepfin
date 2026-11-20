// Takes a person's library away (a server): their spaces are deleted or handed over, their library is closed and their folder forgotten.
import type {LibraryIndex} from './library/index.js'
import type {PersonLibraries} from './library/personLibraries.js'
import {forgetPersonFolder, removeLibrary, type PersonLibraryDeps, type RemoveChoice} from './library/personLibrary.js'

export async function removePersonLibrary(
  deps: {rules: PersonLibraryDeps; index: LibraryIndex; libraries?: PersonLibraries; mediaRoot(): string | undefined; changed(): void},
  personId: string,
  choice: RemoveChoice,
  to: string,
): Promise<{spaces: number; items: number}> {
  const {index, libraries} = deps
  await libraries?.ensure(to)
  const removed = await removeLibrary(deps.rules, personId, choice, to)
  if (libraries) {
    // the spaces now belong to [to]: what they hold moves to [to]'s library
    if (choice === 'move') await libraries.moveToOwners(() => index.flush())
    // what their library still holds (their own playlists) goes with them; then it is closed and marked removed (its records stay on disk)
    for (const list of index.collectionList()) if (libraries.ownsList(personId, list)) index.deleteCollection(list.id)
    await index.flush()
    const closed = await libraries.retire(personId)
    // their folder held their library's records, which are gone with it when the files are
    const media = deps.mediaRoot()
    if (closed && choice === 'delete' && media) await forgetPersonFolder(media, personId)
    deps.changed()
  }
  return removed
}
