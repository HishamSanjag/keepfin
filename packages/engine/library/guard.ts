// Requests from a person on a server: every item, collection or space id they name that is hidden from them is swapped for an id that
// exists nowhere, so the operation answers exactly as it does for an unknown id; one they can see but not change is refused in words.
// The table of what each operation names is opRules.ts, so no operation has to remember.
import type {Request} from '../../shared/contracts.js'
import type {Collection} from '../../shared/library.js'
import {atLeast, type Standing} from '../../shared/visibility.js'
import {OP_RULES} from './opRules.js'
import type {LibraryVisibility} from './visibility.js'

export const NOT_ALLOWED = 'You do not have permission to do that here.'

export type Guarded = {request: Request; restore<T>(answer: T): T}

export type GuardDeps = {
  visibility: LibraryVisibility
  /** A collection by id, or undefined when there is none. */
  collection(id: string): Collection | undefined
}

export function guardRequest(original: Request, deps: GuardDeps): Guarded {
  const {visibility} = deps
  const request: Record<string, unknown> = {...original}
  const rule = OP_RULES[original.op]
  const swapped = new Map<string, string>()
  const unknown = (id: string) => {
    const stand = `\u0000hidden-${swapped.size}`
    swapped.set(stand, id)
    return stand
  }
  const need = (needs: Standing | ((request: Request) => Standing)) => (typeof needs === 'function' ? needs(original) : needs)
  const refuse = (): never => {
    throw new Error(NOT_ALLOWED)
  }

  /** The id as it goes on: swapped when it is hidden, refused when it is seen but out of reach. */
  const check = (kind: 'item' | 'collection' | 'space', id: unknown, needs: Standing): unknown => {
    if (typeof id !== 'string') return id
    if (kind === 'collection') {
      const found = deps.collection(id)
      if (!found || found.kind === 'own' || !visibility.collection(found)) return unknown(id)
      return visibility.mayIn(found.space, needs) ? id : refuse()
    }
    const standing = kind === 'item' ? visibility.standingOfId(id) : visibility.standing(id)
    if (standing === undefined) return unknown(id)
    return atLeast(standing, needs) ? id : refuse()
  }

  if (original.op === 'libraryAddFrom' && Array.isArray(request.collectionIds)) {
    // a collection adds the items of it the person can see, never the rest
    const ids = Array.isArray(request.ids) ? [...request.ids] : []
    for (const id of request.collectionIds) {
      const found = typeof id === 'string' ? deps.collection(id) : undefined
      if (found && found.kind !== 'own') ids.push(...(visibility.collection(found)?.itemIds ?? []))
    }
    request.ids = ids
    request.collectionIds = []
  }
  if (rule?.id && request.id !== undefined) request.id = check(rule.id.kind, request.id, need(rule.id.needs))
  if (rule?.ids && Array.isArray(request.ids)) request.ids = request.ids.map((id) => check(rule.ids!.kind, id, need(rule.ids!.needs)))
  if (rule?.into && request.space !== undefined && request.space !== null) request.space = check('space', request.space, rule.into)

  return {
    request: request as Request,
    restore<T>(answer: T): T {
      if (!swapped.size || answer === undefined || answer === null) return answer
      let text = JSON.stringify(answer)
      for (const [stand, id] of swapped) text = text.split(JSON.stringify(stand).slice(1, -1)).join(JSON.stringify(id).slice(1, -1))
      return JSON.parse(text) as T
    },
  }
}
