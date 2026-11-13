// Who may see and steer which downloads (Keepfin Server): an owner sees every job, a person only the ones they started.
import type {Job} from './contracts.js'

export type JobCaller = {personId: string; role: 'owner' | 'person'}

/** A job with no stamp belongs to the primary person (every job made before people existed). */
export const ownerOf = (job: Pick<Job, 'owner'>, primaryPersonId: string): string => job.owner ?? primaryPersonId

export function mayActOn(job: Pick<Job, 'owner'>, caller: JobCaller, primaryPersonId: string): boolean {
  return caller.role === 'owner' || ownerOf(job, primaryPersonId) === caller.personId
}

export function jobsFor<T extends Pick<Job, 'owner'>>(jobs: readonly T[], caller: JobCaller, primaryPersonId: string): T[] {
  return caller.role === 'owner' ? [...jobs] : jobs.filter((job) => mayActOn(job, caller, primaryPersonId))
}

/** The stamp a new job gets: nothing for the primary person, so their queue stays as it always was. */
export const stampFor = (personId: string, primaryPersonId: string): string | undefined => (personId === primaryPersonId ? undefined : personId)
