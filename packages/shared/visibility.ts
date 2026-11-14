// Who sees which library items on a server: the one rule every screen, push and media route asks.
// An owner sees everything; a person sees what they added and what is in the spaces shared with them.

/** Who may see a space's items: owners only (the default), everyone, or the chosen people (ids). */
export type SpaceAccess = 'owners' | 'everyone' | {people: string[]}

export type Viewer = {personId: string; role: 'owner' | 'person'}

const MAX_PEOPLE = 500
const MAX_ID = 200

/** The access a space has when none was set. */
export const DEFAULT_ACCESS: SpaceAccess = 'owners'

/** True for the default, so a space with it carries no `access` at all. */
export const isDefaultAccess = (access: SpaceAccess | undefined): boolean => access === undefined || access === 'owners'

/** Whether the space's access lets this viewer in (an owner always is). */
export function admits(access: SpaceAccess | undefined, viewer: Viewer): boolean {
  if (viewer.role === 'owner') return true
  if (access === 'everyone') return true
  return typeof access === 'object' && access !== null && access.people.includes(viewer.personId)
}

/** Whether the item exists for the viewer: they are an owner, they added it, or its space admits them. */
export function itemVisible(viewer: Viewer, item: {space: string; addedBy?: string}, accessOf: (space: string) => SpaceAccess | undefined): boolean {
  return viewer.role === 'owner' || item.addedBy === viewer.personId || admits(accessOf(item.space), viewer)
}

/** Whether the space is listed for the viewer: it admits them, or it holds an item they added. */
export function spaceListed(viewer: Viewer, spaceId: string, accessOf: (space: string) => SpaceAccess | undefined, holdsOwn: (space: string) => boolean): boolean {
  return admits(accessOf(spaceId), viewer) || holdsOwn(spaceId)
}

/** Reads an access value from a request; anything else is refused. Sorted and de-duplicated people. */
export function parseAccess(raw: unknown): SpaceAccess {
  if (raw === 'owners' || raw === 'everyone') return raw
  const people = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as {people?: unknown}).people : undefined
  if (!Array.isArray(people) || people.length > MAX_PEOPLE || !people.every((id) => typeof id === 'string' && id.length > 0 && id.length <= MAX_ID))
    throw new Error('Choose who can see this space.')
  return {people: [...new Set(people as string[])].sort()}
}

/** Whether two access values let in the same people. */
export const sameAccess = (a: SpaceAccess | undefined, b: SpaceAccess | undefined): boolean => JSON.stringify(a ?? DEFAULT_ACCESS) === JSON.stringify(b ?? DEFAULT_ACCESS)

/** A short phrase for logs: "owners only", "everyone" or "2 chosen people". */
export function describeAccess(access: SpaceAccess | undefined): string {
  if (access === 'everyone') return 'everyone'
  if (typeof access === 'object' && access !== null) return `${access.people.length} chosen ${access.people.length === 1 ? 'person' : 'people'}`
  return 'owners only'
}
