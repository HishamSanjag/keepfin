// The "other device" of Leave the server: this computer offers a new, empty library of its own (no network). Combining the server's library
// into it with `heldOnly` makes this computer's own library with exactly the items it holds a file for; the server is never asked anything.
import {ensureRecordsTree, recordsPath} from '../store/keepfinFolder.js'
import type {MergeNet} from './types.js'

export const LOCAL_DEVICE_ID = 'local'

export function localEmptyNet(deps: {newId(): string}): MergeNet {
  const only = (deviceId: string) => deviceId === LOCAL_DEVICE_ID
  return {
    offer: (deviceId) => (only(deviceId) ? {libraryId: deps.newId(), name: 'This computer'} : undefined),
    deviceName: (deviceId) => (only(deviceId) ? 'This computer' : ''),
    online: (deviceId) => only(deviceId),
    // the new library: a records root of the Keepfin folder with an identity of its own, the way a join makes one, with nothing to pull
    async join(_deviceId, libraryId, name, target) {
      await ensureRecordsTree(recordsPath(target.root, target.records))
      const actor = deps.newId()
      return {root: target.root, records: target.records, libraryId, replicaId: deps.newId(), actor, name, hostActor: actor, segments: 0} as unknown as ReturnType<MergeNet['join']> extends Promise<infer J> ? J : never
    },
    holds: () => undefined,
    published: async () => true,
    leave: async () => true,
    reachable: () => true,
  }
}
