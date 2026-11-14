// Who is asking, carried through the async work of one request, so every way a job is made stamps its owner
// without each queue method growing a parameter. Background work (follow checks, retries) runs outside any request: no stamp.
import {AsyncLocalStorage} from 'node:async_hooks'

const actor = new AsyncLocalStorage<{owner?: string}>()

/** Runs [work] as the person [owner] (undefined: the primary person). */
export const asPerson = <T>(owner: string | undefined, work: () => T): T => actor.run({owner}, work)

/** The stamp for a job made now. */
export const currentOwner = (): string | undefined => actor.getStore()?.owner
