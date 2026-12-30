// Spaces other people share with a person, as an app's sync routes list them (SERVER-MODE-SPEC 4.3.1). What is visible is always
// asked of the caller's LibraryVisibility: nothing here decides who may see what.
import {createHash} from 'node:crypto'
import type {Level} from '../../shared/visibility.js'
import type {LibraryItemKind, Space, SpaceKind} from '../../shared/library.js'
import type {LibraryEntry} from './index.js'
import type {LibraryVisibility} from './visibility.js'

export type SharedCaller = {personId: string; role: 'owner' | 'person'}
export type SharedSpace = {id: string; name: string; kind: SpaceKind; ownerName: string; level: Level; count: number; bytes: number}
export type SharedItem = {
  id: string
  title: string
  artist?: string
  album?: string
  albumArtist?: string
  track?: number
  disc?: number
  year?: number
  genre?: string
  duration?: number
  media: LibraryItemKind
  content: string
  size: number
  addedAt: number
  hasArt: boolean
  /** The caller's own favourite. */
  favorite: boolean
}
export type SharedContent = {content: string; size: number}

export interface HostShared {
  spaces(caller: SharedCaller): Promise<{version: string; spaces: SharedSpace[]}>
  /** One page ordered by item id; undefined when the space is not (or no longer) visible to the caller. */
  items(caller: SharedCaller, spaceId: string, after: string | undefined, limit: number): Promise<{items: SharedItem[]; next?: string} | undefined>
  /** The cover file of a visible item. */
  art(caller: SharedCaller, itemId: string): Promise<string | undefined>
  /** The file of a visible item whose content is [hex], or undefined. */
  file(caller: SharedCaller, itemId: string, hex: string): Promise<string | undefined>
}

export type HostSharedDeps = {
  visibility(caller: SharedCaller): LibraryVisibility
  spaces(): Space[]
  ownerOf(spaceId: string): string
  nameOf(personId: string): string | undefined
  itemsOf(spaceId: string): LibraryEntry[]
  lookup(id: string): LibraryEntry | undefined
  artPath(id: string): Promise<string | undefined>
  /** The ids the caller marked as favourites. */
  favoriteIds(caller: SharedCaller): string[]
  /** The recorded content of each item of one owner's library, by item id. */
  contents(ownerId: string): Promise<Map<string, SharedContent>>
  /** The file of this content in the owner's library, or null. */
  findFile(ownerId: string, content: string): Promise<string | null>
}

export const MAX_SHARED_PAGE = 2000

export function hostShared(deps: HostSharedDeps): HostShared {
  /** Contents and counts are read once per library change (a page of a long list asks many times). */
  let readAt = 0
  type Contents = Map<string, SharedContent>
  const orders = new Map<string, {have: Contents; entries: LibraryEntry[]}>()
  const contents = new Map<string, Promise<Contents>>()
  const stats = new Map<string, {have: Contents; read: Promise<{count: number; bytes: number; digest: string}>}>()
  const fresh = () => {
    // what is read is kept a few seconds: a page of a long list asks many times, and a change shows within moments
    if (Date.now() - readAt < 3000) return
    readAt = Date.now()
    contents.clear()
    orders.clear()
    stats.clear()
  }
  const contentsOf = (ownerId: string) => {
    fresh()
    let found = contents.get(ownerId)
    if (!found) contents.set(ownerId, (found = deps.contents(ownerId)))
    return found
  }

  /** The folder spaces another person owns that this caller may see, with the level they reach. */
  const reachable = (caller: SharedCaller, see: LibraryVisibility) =>
    deps.spaces().flatMap((space) => {
      if (space.type !== 'folder' || space.deviceOnly || deps.ownerOf(space.id) === caller.personId) return []
      const standing = see.standing(space.id)
      return standing && standing !== 'own' ? [{space, level: standing}] : []
    })

  /** The items of a space in order, for the contents given: the two always come from one moment, also while files arrive. */
  const listed = (have: Contents, spaceId: string) => {
    let found = orders.get(spaceId)
    if (found?.have !== have) orders.set(spaceId, (found = {have, entries: deps.itemsOf(spaceId).filter((entry) => have.has(entry.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))}))
    return found.entries
  }

  /** What one space holds, read once per library change; who may see it is asked again every time, so revoking shows at once. */
  const statsOf = async (ownerId: string, spaceId: string) => {
    const have = await contentsOf(ownerId)
    let found = stats.get(spaceId)
    if (found?.have !== have) {
      const read = (async () => {
        let bytes = 0
        const digest = createHash('sha256')
        const items = listed(have, spaceId)
        for (const entry of items) {
          const recorded = have.get(entry.id)!
          bytes += recorded.size
          digest.update(`${entry.id}|${recorded.content}|${entry.title}|${entry.artist ?? ''}|${entry.album ?? ''}|${entry.track ?? ''}|${entry.hasArt}
`)
        }
        return {count: items.length, bytes, digest: digest.digest('hex')}
      })()
      stats.set(spaceId, (found = {have, read}))
    }
    return found.read
  }

  async function build(caller: SharedCaller) {
    const spaces: SharedSpace[] = []
    const hash = createHash('sha256')
    const reach = reachable(caller, deps.visibility(caller))
    // a favourite changes the items the caller reads, so it is part of the version
    const inShared = new Set(reach.map((one) => one.space.id))
    hash.update(deps.favoriteIds(caller).filter((id) => inShared.has(deps.lookup(id)?.space ?? '')).sort().join(',') + ';')
    for (const {space, level} of reach) {
      const owner = deps.ownerOf(space.id)
      const {count, bytes, digest} = await statsOf(owner, space.id)
      const shown: SharedSpace = {id: space.id, name: space.name, kind: space.kind, ownerName: deps.nameOf(owner) ?? 'someone', level: level as Level, count, bytes}
      spaces.push(shown)
      hash.update(`${JSON.stringify(shown)}${digest}
`)
    }
    spaces.sort((a, b) => (a.id < b.id ? -1 : 1))
    return {version: hash.digest('hex').slice(0, 24), spaces}
  }
  return {
    spaces(caller) {
      fresh()
      return build(caller)
    },
    async items(caller, spaceId, after, limit) {
      const hit = reachable(caller, deps.visibility(caller)).find((one) => one.space.id === spaceId)
      if (!hit) return undefined
      const owner = deps.ownerOf(spaceId)
      const have = await contentsOf(owner)
      const all = listed(have, spaceId)
      let from = 0
      if (after) {
        from = all.findIndex((entry) => entry.id > after)
        if (from < 0) from = all.length
      }
      const likes = new Set(deps.favoriteIds(caller))
      const page = all.slice(from, from + Math.max(1, Math.min(limit, MAX_SHARED_PAGE)))
      const items = page.map((entry): SharedItem => {
        const recorded = have.get(entry.id)!
        const item: SharedItem = {id: entry.id, title: entry.title, media: entry.kind, content: recorded.content, size: recorded.size, addedAt: entry.addedAt, hasArt: entry.hasArt, favorite: likes.has(entry.id)}
        if (entry.artist) item.artist = entry.artist
        if (entry.album) item.album = entry.album
        if (entry.albumArtist) item.albumArtist = entry.albumArtist
        if (entry.track !== undefined) item.track = entry.track
        if (entry.disc !== undefined) item.disc = entry.disc
        if (entry.year !== undefined) item.year = entry.year
        if (entry.genre) item.genre = entry.genre
        if (entry.duration !== undefined) item.duration = entry.duration
        return item
      })
      const last = page[page.length - 1]
      return {items, ...(from + page.length < all.length && last ? {next: last.id} : {})}
    },
    async art(caller, itemId) {
      const entry = visibleShared(caller, itemId)
      return entry?.hasArt ? deps.artPath(itemId) : undefined
    },
    async file(caller, itemId, hex) {
      const entry = visibleShared(caller, itemId)
      if (!entry) return undefined
      const owner = deps.ownerOf(entry.space)
      const recorded = (await contentsOf(owner)).get(itemId)
      if (recorded?.content !== `sha256:${hex}`) return undefined
      return (await deps.findFile(owner, recorded.content)) ?? undefined
    },
  }

  /** An item of a space shared with the caller (their own items are served by the ordinary revisions route). */
  function visibleShared(caller: SharedCaller, itemId: string): LibraryEntry | undefined {
    const entry = deps.lookup(itemId)
    return entry && reachable(caller, deps.visibility(caller)).some((one) => one.space.id === entry.space) ? entry : undefined
  }
}

