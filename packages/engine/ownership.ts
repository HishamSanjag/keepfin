// Download steering for people (Keepfin Server): a person may act only on their own downloads.
import type {Request} from '../shared/contracts.js'
import {mayActOn, type JobCaller} from '../shared/jobsFor.js'

/** The requests that act on one download (by id) or on a whole collection of them (group ops). */
const STEERING = new Set([
  'cancel', 'pause', 'resume', 'retry', 'saveAgain', 'remove', 'removeFailed', 'moveUp', 'deleteFile', 'open', 'reveal',
  'pauseGroup', 'resumeGroup', 'cancelGroup', 'retryGroup', 'removeGroup', 'openGroupLink', 'downloadAnyway',
])

export const STEERING_REFUSAL = 'This download belongs to someone else.'

/** Throws unless [caller] may steer what [request] names; owners may steer everything. */
export function assertMayAct(request: Request, caller: JobCaller, primaryPersonId: string, queue: {jobsOf(id: unknown): {owner?: string}[]}) {
  if (caller.role === 'owner' || !STEERING.has(request.op)) return
  // an id that names nothing is left for the operation itself to report
  if (queue.jobsOf(request.id).some((job) => !mayActOn(job, caller, primaryPersonId))) throw new Error(STEERING_REFUSAL)
}
