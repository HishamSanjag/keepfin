// What a test device passes to ServerFiles besides the store: its own place id, the library's state file and the placement writer.
import path from 'node:path'
import {storePlacer} from '../../packages/engine/server/serverFiles.js'
import {openKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import type {KeepfinStore} from '../../packages/engine/store/store.js'

/** [state] is the folder the device's store was opened over (its outbox is `<state>/outbox`). */
export async function ownOf(root: string, state: string, store: KeepfinStore) {
  const opened = await openKeepfinFolder(root)
  if (!opened.ok) throw new Error('the folder did not open')
  const replicaId = opened.folder.replicaId
  return {replicaId, dbPath: path.join(state, 'state', 'library-state.v1.db'), place: storePlacer(store, replicaId)}
}
