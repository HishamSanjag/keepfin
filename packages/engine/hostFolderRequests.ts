// The requests that belong to the Keepfin folder's own services (copies, devices, places, server, combine, storage and setup),
// answered from the booted folder, or with the plain "not available" answer when there is none. Split out of host.ts.
import {emptyCombineState} from '../shared/combine.js'
import type {Request} from '../shared/contracts.js'
import type {StorageArgs} from '../shared/storage.js'
import {flagOffState, type KeepfinBoot} from './keepfinBoot.js'
import {unavailableState} from './net/ops.js'
import type {Caller} from './hostTypes.js'

/** The answer to a folder request, or undefined when [request] is not one (the host goes on with its own operations). */
export function folderRequest(request: Request, caller: Caller, folder: KeepfinBoot | undefined, hasPersonLibraries: boolean): {answer: unknown} | undefined {
  const op = request.op
  if (op.startsWith('copies')) {
    if (folder) return {answer: folder.handleCopies(op, request.copies ?? {})}
    if (op === 'copiesState') return {answer: {available: false, places: [], rows: [], review: [], reviewMore: 0, syncing: false}}
    throw new Error('Unknown operation.')
  }
  if (op.startsWith('devices')) return {answer: folder ? folder.handleDevices(op, request.devices ?? {}) : unavailableState('Devices need the Keepfin folder.')}
  if (op === 'whereState' || op === 'whereItem') {
    // the places list counts the whole library and names its spaces: a member gets the "nothing here" answer
    if (op === 'whereState' && caller.role !== 'owner') return {answer: {available: false, places: [], singles: []}}
    if (folder) return {answer: folder.handleWhere(op, request.id)}
    return {answer: op === 'whereItem' ? {places: []} : {available: false, places: [], singles: []}}
  }
  if (op.startsWith('server')) {
    if (folder && !hasPersonLibraries) return {answer: folder.handleServer(op, request.server ?? {}, request.combine)}
    throw new Error('This is not available on the server.')
  }
  if (op.startsWith('combine')) return {answer: folder ? folder.handleCombine(op, request.combine ?? {}) : emptyCombineState('Combining libraries needs the Keepfin folder.')}
  if (op.startsWith('storage') || op.startsWith('setup')) {
    // The renderer nests the arguments in `storage`; the desktop smoke sends them flat. Both reach the service.
    if (folder) return {answer: folder.handle(op, {...(request as unknown as StorageArgs), ...(request.storage ?? {})})}
    if (op === 'storageState') return {answer: flagOffState}
    throw new Error('Unknown operation.')
  }
  return undefined
}
