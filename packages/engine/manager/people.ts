// A server with several people: where each person's downloads go by default, and what each may look at or add to.
import type {CookieSource} from '../../shared/policy.js'
import {defaultSpaceFor, folderSpaces, type DownloadKind, type LibrarySettings} from '../../shared/library.js'

export type PeopleRules = {
  /** The two default spaces of a person (undefined: the library's own routes). */
  routesFor(owner: string | undefined): {music: string; other: string} | undefined
  /** A test for the spaces the person reaches at that level, or undefined when nothing is hidden from them. */
  visibleFor(owner: string | undefined, needs: 'view' | 'add'): ((item: {space: string}) => boolean) | undefined
  /** Whether the person may add to this space. */
  mayAdd(owner: string | undefined, spaceId: string): boolean
  /** The cookies an engine request of this person uses for a link: their own sign-ins, and the server's when an owner allowed it. */
  cookiesFor?(owner: string, url?: string): CookieSource | undefined
  /** Whether members fall back on the first person's sign-ins. */
  sharesSignIns?(): boolean
  /** Throws, in plain words, when adding to this space would go over the limit of the person who owns it. */
  checkRoom?(owner: string | undefined, spaceId: string, bytes?: number): void
}

/** The expected size of a new download, after checking that it fits where it is going (the size is unknown for some links). */
export function sizeThatFits(rules: PeopleRules | undefined, owner: string | undefined, spaceId: string | undefined, bytes: number | undefined): number | undefined {
  if (spaceId && bytes) rules?.checkRoom?.(owner, spaceId, bytes)
  return bytes
}

/** The library settings with the routes of the person [owner] (a server gives each person their own spaces). */
export function routedLibrary(rules: PeopleRules | undefined, library: LibrarySettings, owner: string | undefined): LibrarySettings {
  const routes = rules?.routesFor(owner)
  // only the person's routed spaces count, so a video never finds someone else's video space by kind
  const ids = new Set(Object.values(routes ?? {}))
  return routes ? {...library, routes, spaces: library.spaces.filter((space) => ids.has(space.id))} : library
}

/** Refuses a space the person may not add to; with no choice made, it says they have no space of their own yet. */
export function requireMayAdd(rules: PeopleRules | undefined, owner: string | undefined, spaceId: string, chosen: boolean): void {
  if (!rules || rules.mayAdd(owner, spaceId)) return
  throw new Error(chosen ? 'Choose one of your spaces to save to.' : 'You have no space to save to yet. Create one first.')
}

/** The space a new download saves into: the person's choice, else their default. Smart spaces store nothing, so they are never a place to save to. */
export function chooseSpace(rules: PeopleRules | undefined, library: LibrarySettings, url: string, input: unknown, owner: string | undefined, kind?: DownloadKind): string {
  const asked = input !== undefined && input !== null
  const chosen = asked ? input : defaultSpaceFor(url, routedLibrary(rules, library, owner), kind)
  if (typeof chosen !== 'string' || !folderSpaces(library.spaces).some((space) => space.id === chosen)) throw new Error('Choose one of your spaces to save to.')
  requireMayAdd(rules, owner, chosen, asked)
  rules?.checkRoom?.(owner, chosen)
  return chosen
}