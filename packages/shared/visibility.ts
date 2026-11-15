// Who sees and changes what in a library on a server: the one rule every screen, push and media route asks.
// A space belongs to one person; its owner decides who else gets in and how far (view, add, manage). Nothing else opens a space.

/** How far a person who is not the owner may go in a shared space. Each level includes the one before. */
export type Level = 'view' | 'add' | 'manage'

/** Who else gets into a space: everyone who signs in, and chosen people (by id), each at one level. Absent: nobody. */
export type SpaceAccess = {everyone?: Level; people?: Record<string, Level>}

export type Viewer = {personId: string}

/** What a person is to a space: its owner, or the level it was shared at. */
export type Standing = 'own' | Level

export const LEVELS: readonly Level[] = ['view', 'add', 'manage']
export const isLevel = (value: unknown): value is Level => typeof value === 'string' && (LEVELS as readonly string[]).includes(value)

const RANK: Record<Standing, number> = {view: 1, add: 2, manage: 3, own: 4}
const MAX_PEOPLE = 500
const MAX_ID = 200

/** Whether a standing reaches the needed one; no standing reaches nothing. */
export const atLeast = (standing: Standing | undefined, needed: Standing): boolean => !!standing && RANK[standing] >= RANK[needed]

/** The higher of two levels (either may be missing). */
const higher = (a: Level | undefined, b: Level | undefined): Level | undefined => (a && b ? (RANK[a] >= RANK[b] ? a : b) : (a ?? b))

/** What the viewer is to a space owned by [ownerId] and shared as [access]: nothing when it is neither theirs nor shared with them. */
export function standingOf(viewer: Viewer, ownerId: string, access: SpaceAccess | undefined): Standing | undefined {
  if (viewer.personId === ownerId) return 'own'
  return higher(access?.everyone, access?.people?.[viewer.personId])
}

/** True when the access lets nobody in (a space with it carries none). */
export const isDefaultAccess = (access: SpaceAccess | undefined): boolean => !access || (!access.everyone && !Object.keys(access.people ?? {}).length)

/** The access with nothing empty in it, people sorted; undefined when nobody is let in. */
export function tidyAccess(access: SpaceAccess | undefined): SpaceAccess | undefined {
  if (!access) return undefined
  const out: SpaceAccess = {}
  if (access.everyone) out.everyone = access.everyone
  const people = Object.entries(access.people ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  if (people.length) out.people = Object.fromEntries(people)
  return isDefaultAccess(out) ? undefined : out
}

/** Reads an access value from a request; anything else is refused. [isPerson] drops nothing: an id that is not a person is refused too. */
export function parseAccess(raw: unknown, isPerson: (id: string) => boolean = () => true): SpaceAccess {
  const refuse = () => new Error('Choose who can see this space.')
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw refuse()
  const {everyone, people} = raw as {everyone?: unknown; people?: unknown}
  const out: SpaceAccess = {}
  if (everyone !== undefined && everyone !== null) {
    if (!isLevel(everyone)) throw refuse()
    out.everyone = everyone
  }
  if (people !== undefined && people !== null) {
    if (typeof people !== 'object' || Array.isArray(people)) throw refuse()
    const entries = Object.entries(people as Record<string, unknown>)
    if (entries.length > MAX_PEOPLE) throw refuse()
    const chosen: Record<string, Level> = {}
    for (const [id, level] of entries) {
      if (!id || id.length > MAX_ID || !isLevel(level) || !isPerson(id)) throw refuse()
      chosen[id] = level
    }
    out.people = chosen
  }
  return tidyAccess(out) ?? {}
}

/** An access saved by an earlier version ('owners', 'everyone', or a list of people) in today's shape. */
export function migrateAccess(raw: unknown): SpaceAccess | undefined {
  if (raw === 'everyone') return {everyone: 'view'}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const value = raw as {people?: unknown; everyone?: unknown}
  if (Array.isArray(value.people)) {
    const ids = value.people.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= MAX_ID)
    return tidyAccess({people: Object.fromEntries(ids.map((id) => [id, 'view' as Level]))})
  }
  try {
    return tidyAccess(parseAccess(value))
  } catch {
    return undefined
  }
}

/** Whether two access values let in the same people at the same levels. */
export const sameAccess = (a: SpaceAccess | undefined, b: SpaceAccess | undefined): boolean => JSON.stringify(tidyAccess(a) ?? null) === JSON.stringify(tidyAccess(b) ?? null)

/** A short phrase for logs: "nobody else", "everyone (add)" or "Bea (view), Cy (manage)"; [nameOf] turns an id into a name. */
export function describeAccess(access: SpaceAccess | undefined, nameOf: (id: string) => string = (id) => id): string {
  const tidy = tidyAccess(access)
  if (!tidy) return 'nobody else'
  const parts = [...(tidy.everyone ? [`everyone (${tidy.everyone})`] : []), ...Object.entries(tidy.people ?? {}).map(([id, level]) => `${nameOf(id)} (${level})`)]
  return parts.join(', ')
}
