import type {Collection, Space} from '../../shared/library.js'
import type {LibraryEntry, LibraryPersistence, PersistedDelta, PersistedLibrary} from './index.js'

/** One person's library: their id and the persistence that stores it. */
export type PartitionPart = {personId: string; persistence: LibraryPersistence}

export type PartitionOptions = {
  parts: PartitionPart[]
  /** The person whose library owns a space. An unknown or absent space belongs to the first owner. */
  ownerOf(spaceId: string | undefined): string
  /** The first owner: their library also holds the routes. */
  primary: string
  /** Who a collection belongs to, when the host knows (a new own playlist). Asked first. */
  collectionOwner?(collection: Collection): string | undefined
  /** An item changes owner: its personal fields change hands. Called once per moved entry, before anything is written. */
  onMove?(entry: LibraryEntry, from: string, to: string): void
  /** Called after the moves of a save are decided and before the first write: what they changed outside the libraries is made durable. */
  beforeMovesWritten?(): void | Promise<void>
  /** Called once both libraries of every move have been written. */
  movesDone?(): void | Promise<void>
  /** A library shows a space (each time the union is rebuilt): the host records its owner when the space has none yet. */
  spaceSeen?(spaceId: string, personId: string): void
}

/** What one library last showed: what the union is rebuilt from, and what its remote changes update. */
type Snap = {items: Map<string, LibraryEntry>; collections: Map<string, Collection>; spaces: Space[]; routes?: PersistedLibrary['routes']}

type Touched = NonNullable<PersistedLibrary['touched']>
type Payload = {items: LibraryEntry[]; collections: Collection[]; spaces?: Space[]; routes?: PersistedLibrary['routes']; ids?: string[]}

const isWhole = (result: PersistedDelta | PersistedLibrary): result is PersistedLibrary => !('removedItems' in result)

/**
 * One LibraryIndex over several per-person libraries (dev-docs/plans/SERVER-MODE-SPEC.md 1.2). Every item, collection and space is
 * stored in the library of its owner; the index sees the union.
 */
export class PartitionedPersistence implements LibraryPersistence {
  private readonly parts: PartitionPart[]
  private readonly listeners = new Set<() => void>()
  private readonly unsubscribers = new Map<string, () => void>()
  private readonly snaps = new Map<string, Snap>()
  /** Who holds each id right now (updated on load, save and remote changes). */
  private readonly itemHolder = new Map<string, string>()
  private readonly collectionHolder = new Map<string, string>()
  private readonly spaceHolder = new Map<string, string>()
  /** Items a second library still holds after a crash between the two writes of a move: removed there by the next save. */
  private readonly stale = new Map<string, Set<string>>()

  constructor(private readonly options: PartitionOptions) {
    this.parts = options.parts
    for (const part of this.parts) this.attach(part)
  }

  private attach(part: PartitionPart) {
    this.snaps.set(part.personId, {items: new Map(), collections: new Map(), spaces: []})
    part.persistence.keepForeign?.()
  }

  /** Each part tells the listeners while there are any. */
  private subscribe(part: PartitionPart) {
    this.unsubscribers.set(part.personId, part.persistence.onRemoteChange(() => this.listeners.forEach((listener) => listener())))
  }

  /** A person's library that appears while the host runs (their first sign-in): loaded now, then part of every later read and save. */
  async addPart(part: PartitionPart): Promise<void> {
    if (this.snaps.has(part.personId)) throw new Error('That library is already part of this one.')
    const model = await part.persistence.load()
    // the lookup above is repeated after the await: two calls for one person must not both add
    if (this.snaps.has(part.personId)) throw new Error('That library is already part of this one.')
    this.attach(part)
    this.setSnap(part.personId, model)
    this.parts.push(part)
    if (this.listeners.size) this.subscribe(part)
  }

  /** What a library holds right now (a library that holds anything cannot leave). */
  holding(personId: string): {items: number; collections: number; spaces: number} {
    const snap = this.snaps.get(personId)
    return {items: snap?.items.size ?? 0, collections: snap?.collections.size ?? 0, spaces: snap?.spaces.length ?? 0}
  }

  /** A library that leaves while the host runs (its person was removed): false while it still holds anything, so nothing is lost with it. */
  removePart(personId: string): boolean {
    const snap = this.snaps.get(personId)
    if (!snap || personId === this.options.primary) return false
    if (snap.items.size || snap.collections.size || snap.spaces.length) return false
    this.unsubscribers.get(personId)?.()
    this.unsubscribers.delete(personId)
    this.snaps.delete(personId)
    const at = this.parts.findIndex((part) => part.personId === personId)
    if (at >= 0) this.parts.splice(at, 1)
    return true
  }

  /** How many things a library other than their owner's still holds (what a start-up move will take). */
  misplaced(): {items: number; collections: number; spaces: number} {
    const wrong = (holder: Map<string, string>, properOf: (id: string) => string | undefined) => [...holder].filter(([id, person]) => this.snaps.has(properOf(id) ?? '') && properOf(id) !== person).length
    const itemSpace = (id: string) => {
      const held = this.itemHolder.get(id)
      const entry = held === undefined ? undefined : this.snaps.get(held)?.items.get(id)
      return entry && this.options.ownerOf(entry.space)
    }
    const listOwner = (id: string) => {
      const held = this.collectionHolder.get(id)
      const found = held === undefined ? undefined : this.snaps.get(held)?.collections.get(id)
      return found && this.collectionPerson(found)
    }
    return {items: wrong(this.itemHolder, itemSpace), collections: wrong(this.collectionHolder, listOwner), spaces: wrong(this.spaceHolder, (id) => this.options.ownerOf(id))}
  }

  ownerOfItem(id: string): string | undefined {
    return this.itemHolder.get(id)
  }

  ownerOfCollection(id: string): string | undefined {
    return this.collectionHolder.get(id)
  }

  ownerOfSpace(id: string): string {
    return this.options.ownerOf(id)
  }

  /** The library that holds a space right now. */
  holderOfSpace(id: string): string | undefined {
    return this.spaceHolder.get(id)
  }

  /** The person a collection belongs to (see collectionPerson). */
  personOfCollection(collection: Collection): string {
    return this.collectionPerson(collection)
  }

  private collectionPerson(collection: Collection): string {
    return this.options.collectionOwner?.(collection) ?? (collection.space ? this.options.ownerOf(collection.space) : (this.collectionHolder.get(collection.id) ?? this.options.primary))
  }

  private part(personId: string | undefined): PartitionPart {
    return this.parts.find((part) => part.personId === personId) ?? this.parts[0]
  }

  // ------------------------------------------------------------------ reading

  async load(): Promise<PersistedLibrary> {
    const loaded = await Promise.all(this.parts.map((part) => part.persistence.load()))
    this.parts.forEach((part, i) => this.setSnap(part.personId, loaded[i]))
    return this.union()
  }

  private setSnap(personId: string, model: PersistedLibrary) {
    this.snaps.set(personId, {
      items: new Map(model.items.map((entry) => [entry.id, entry])),
      collections: new Map(model.collections.map((collection) => [collection.id, collection])),
      spaces: model.spaces ?? [],
      routes: model.routes,
    })
  }

  /** The union of every library's last model; an id held twice goes to its proper owner's copy. */
  private union(): PersistedLibrary {
    // the spaces first: a space nobody recorded belongs to the library that holds it, and the items are sorted by their space's owner
    const spaces = new Map<string, Space>()
    this.spaceHolder.clear()
    for (const part of this.parts) {
      for (const space of this.snaps.get(part.personId)!.spaces) {
        if (spaces.has(space.id)) continue
        spaces.set(space.id, space)
        this.spaceHolder.set(space.id, part.personId)
        this.options.spaceSeen?.(space.id, part.personId)
      }
    }
    const items = this.pick((snap) => snap.items, (entry) => this.options.ownerOf(entry.space), this.itemHolder, this.stale)
    const collections = this.pick((snap) => snap.collections, (collection) => this.collectionPerson(collection), this.collectionHolder)
    return {items, collections, spaces: [...spaces.values()], routes: this.snaps.get(this.options.primary)?.routes}
  }

  private pick<T extends {id: string}>(of: (snap: Snap) => Map<string, T>, properOf: (value: T) => string, holder: Map<string, string>, stale?: Map<string, Set<string>>): T[] {
    const chosen = new Map<string, {value: T; person: string}>()
    const extra = new Map<string, Set<string>>()
    for (const part of this.parts) {
      for (const [id, value] of of(this.snaps.get(part.personId)!)) {
        const current = chosen.get(id)
        if (!current) chosen.set(id, {value, person: part.personId})
        else if (part.personId === properOf(value) && current.person !== properOf(current.value)) {
          chosen.set(id, {value, person: part.personId})
          ;(extra.get(id) ?? extra.set(id, new Set()).get(id)!).add(current.person)
        } else (extra.get(id) ?? extra.set(id, new Set()).get(id)!).add(part.personId)
      }
    }
    holder.clear()
    for (const [id, {person}] of chosen) holder.set(id, person)
    if (stale) {
      stale.clear()
      for (const [id, persons] of extra) stale.set(id, persons)
    }
    return [...chosen.values()].map((one) => one.value)
  }

  // ------------------------------------------------------------------ remote changes

  async fetchRemote(previous?: unknown): Promise<unknown> {
    const before = (previous as {results?: unknown[]} | undefined)?.results
    return {results: await Promise.all(this.parts.map((part, i) => part.persistence.fetchRemote(before?.[i])))}
  }

  applyRemote(fetched: unknown): PersistedDelta | PersistedLibrary {
    const {results} = fetched as {results: unknown[]}
    const applied = this.parts.map((part, i) => part.persistence.applyRemote(results[i]))
    if (applied.some(isWhole)) {
      this.parts.forEach((part, i) => {
        const result = applied[i]
        if (isWhole(result)) this.setSnap(part.personId, result)
        else this.mergeIntoSnap(part.personId, result)
      })
      return this.union()
    }
    const items = new Map<string, LibraryEntry>()
    const collections = new Map<string, Collection>()
    const removedItems = new Set<string>()
    const removedCollections = new Set<string>()
    this.parts.forEach((part, i) => {
      const delta = applied[i] as PersistedDelta
      const p = part.personId
      this.mergeIntoSnap(p, delta)
      for (const entry of delta.items) {
        const held = this.itemHolder.get(entry.id)
        if (held === undefined || held === p || p === this.options.ownerOf(entry.space)) {
          if (held !== undefined && held !== p) this.markStale(entry.id, held)
          this.itemHolder.set(entry.id, p)
          this.stale.get(entry.id)?.delete(p)
          items.set(entry.id, entry)
        } else this.markStale(entry.id, p)
      }
      for (const id of delta.removedItems) {
        this.stale.get(id)?.delete(p)
        if (this.itemHolder.get(id) === p) {
          this.itemHolder.delete(id)
          removedItems.add(id)
        }
      }
      for (const collection of delta.collections) {
        const held = this.collectionHolder.get(collection.id)
        if (held === undefined || held === p || p === this.collectionPerson(collection)) {
          this.collectionHolder.set(collection.id, p)
          collections.set(collection.id, collection)
        }
      }
      for (const id of delta.removedCollections) {
        if (this.collectionHolder.get(id) === p) {
          this.collectionHolder.delete(id)
          removedCollections.add(id)
        }
      }
    })
    // A move arrives as an add in one library and a remove in another: the add wins.
    for (const id of items.keys()) removedItems.delete(id)
    for (const id of collections.keys()) removedCollections.delete(id)
    return {items: [...items.values()], removedItems: [...removedItems], collections: [...collections.values()], removedCollections: [...removedCollections]}
  }

  private markStale(id: string, personId: string) {
    ;(this.stale.get(id) ?? this.stale.set(id, new Set()).get(id)!).add(personId)
  }

  private mergeIntoSnap(personId: string, delta: PersistedDelta) {
    const snap = this.snaps.get(personId)!
    for (const entry of delta.items) snap.items.set(entry.id, entry)
    for (const id of delta.removedItems) snap.items.delete(id)
    for (const collection of delta.collections) snap.collections.set(collection.id, collection)
    for (const id of delta.removedCollections) snap.collections.delete(id)
  }

  onRemoteChange(listener: () => void): () => void {
    if (!this.listeners.size) for (const part of this.parts) this.subscribe(part)
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size) return
      for (const unsubscribe of this.unsubscribers.values()) unsubscribe()
      this.unsubscribers.clear()
    }
  }

  noteArt(id: string, has: boolean) {
    this.part(this.itemHolder.get(id)).persistence.noteArt?.(id, has)
  }

  artDirOf(id: string, space?: string): string | undefined {
    const person = this.itemHolder.get(id) ?? (space ? this.options.ownerOf(space) : undefined)
    return this.part(person).persistence.artDirOf?.(id, space)
  }

  folderArt(id: string): Promise<string | undefined> {
    return this.part(this.itemHolder.get(id)).persistence.folderArt?.(id) ?? Promise.resolve(undefined)
  }

  // ------------------------------------------------------------------ writing

  /**
   * A thing that changes owner is written to the new owner's library first (pass 1, the old owner keeps it), then removed from
   * the old one (pass 2): a crash in between leaves it in both, never in neither. All payloads are cut from the live model
   * before the first await (the index passes live objects).
   */
  async save(model: PersistedLibrary): Promise<void> {
    const persons = this.parts.map((part) => part.personId)
    const empty = () => new Map<string, Payload>(persons.map((p) => [p, {items: [], collections: [], ids: model.touched ? [] : undefined}]))
    const final = empty()
    const retained = empty()
    const gaining = new Set<string>()
    const losing = new Set<string>()
    const to = (person: string) => (final.has(person) ? person : this.options.primary)
    const touched = model.touched
    const entries = new Map<string, LibraryEntry | undefined>()
    let moved = 0
    // where an item is stored after this save (items added by it are not in itemHolder yet)
    const placed = new Map<string, string>()

    const placeItem = (entry: LibraryEntry) => {
      const owner = to(this.options.ownerOf(entry.space))
      const held = this.itemHolder.get(entry.id)
      placed.set(entry.id, owner)
      final.get(owner)!.items.push(entry)
      final.get(owner)!.ids?.push(entry.id)
      retained.get(owner)!.items.push(entry)
      retained.get(owner)!.ids?.push(entry.id)
      if (held !== undefined && held !== owner && final.has(held)) {
        gaining.add(owner)
        losing.add(held)
        // the old owner's copy is written as it was; the new owner's copy carries the new owner's own fields
        const before = this.options.onMove ? {...entry} : entry
        if (this.options.onMove) {
          this.options.onMove(entry, held, owner)
          moved++
        }
        // Pass 1: the old owner still keeps it (untouched when only ids are sent). Pass 2: no entry for the id there = removed.
        if (touched) final.get(held)!.ids!.push(entry.id)
        else retained.get(held)!.items.push(before)
      }
    }

    if (touched) {
      for (const id of touched.ids) {
        const entry = touched.entry(id)
        entries.set(id, entry)
        if (entry) placeItem(entry)
        else {
          const held = this.itemHolder.get(id)
          if (held !== undefined && final.has(held)) {
            final.get(held)!.ids!.push(id)
            retained.get(held)!.ids!.push(id)
          }
        }
      }
    } else {
      for (const entry of model.items) placeItem(entry)
    }

    // Duplicates a crash left behind: the next save removes them.
    for (const [id, others] of this.stale) {
      for (const person of others) {
        if (!final.has(person) || person === this.itemHolder.get(id)) continue
        losing.add(person)
        if (touched) final.get(person)!.ids!.push(id)
      }
    }

    const collectionPlaces = new Map<string, string>()
    for (const collection of model.collections) {
      const owner = this.collectionPerson(collection)
      const person = final.has(owner) ? owner : this.options.primary
      collectionPlaces.set(collection.id, person)
      final.get(person)!.collections.push(collection)
      const held = this.collectionHolder.get(collection.id)
      if (held !== undefined && held !== person && retained.has(held)) {
        gaining.add(person)
        losing.add(held)
        retained.get(held)!.collections.push(collection)
      }
      retained.get(person)!.collections.push(collection)
    }
    const spacePlaces = new Map<string, string>()
    if (model.spaces) {
      for (const space of model.spaces) {
        const owner = this.options.ownerOf(space.id)
        const person = final.has(owner) ? owner : this.options.primary
        spacePlaces.set(space.id, person)
        final.get(person)!.spaces ??= []
        final.get(person)!.spaces!.push(space)
        const held = this.spaceHolder.get(space.id)
        if (held !== undefined && held !== person && retained.has(held)) {
          gaining.add(person)
          losing.add(held)
          ;(retained.get(held)!.spaces ??= []).push(space)
        }
        ;(retained.get(person)!.spaces ??= []).push(space)
      }
      for (const map of [final, retained]) for (const payload of map.values()) payload.spaces ??= []
    }
    final.get(this.options.primary)!.routes = model.routes
    retained.get(this.options.primary)!.routes = model.routes

    const request = (person: string, payload: Payload): PersistedLibrary => {
      const out: PersistedLibrary = {items: touched ? [] : payload.items, collections: payload.collections, spaces: payload.spaces, routes: payload.routes}
      // an item another library of the union holds: this library's playlists may keep entries for it
      out.foreign = {has: (id) => (placed.get(id) ?? this.itemHolder.get(id) ?? person) !== person}
      if (touched && payload.ids) {
        const ids = [...new Set(payload.ids)]
        const mine = new Map(payload.items.map((entry) => [entry.id, entry]))
        out.touched = {ids, entry: (id) => mine.get(id), all: () => touched.all().filter((entry) => this.options.ownerOf(entry.space) === person)}
      }
      return out
    }
    // Built before any await: the requests carry copies, not the live model.
    const pass1 = persons.filter((p) => !losing.has(p) || gaining.has(p))
    const pass2 = persons.filter((p) => losing.has(p))
    const calls1 = pass1.map((p) => request(p, losing.has(p) ? retained.get(p)! : final.get(p)!))
    const calls2 = pass2.map((p) => request(p, final.get(p)!))
    if (moved) await this.options.beforeMovesWritten?.()
    await Promise.all(pass1.map((p, i) => this.part(p).persistence.save(calls1[i])))
    await Promise.all(pass2.map((p, i) => this.part(p).persistence.save(calls2[i])))
    if (moved) await this.options.movesDone?.()

    this.afterSave(model, touched, entries, collectionPlaces, spacePlaces)
  }

  /** The maps and the cached models follow what was written. */
  private afterSave(model: PersistedLibrary, touched: Touched | undefined, entries: Map<string, LibraryEntry | undefined>, collectionPlaces: Map<string, string>, spacePlaces: Map<string, string>) {
    const place = (entry: LibraryEntry) => {
      const owner = this.snaps.has(this.options.ownerOf(entry.space)) ? this.options.ownerOf(entry.space) : this.options.primary
      const held = this.itemHolder.get(entry.id)
      if (held !== undefined && held !== owner) this.snaps.get(held)!.items.delete(entry.id)
      this.itemHolder.set(entry.id, owner)
      this.snaps.get(owner)!.items.set(entry.id, entry)
    }
    if (touched) {
      for (const [id, entry] of entries) {
        if (entry) place(entry)
        else {
          const held = this.itemHolder.get(id)
          if (held !== undefined) this.snaps.get(held)!.items.delete(id)
          this.itemHolder.delete(id)
        }
      }
    } else {
      for (const snap of this.snaps.values()) snap.items.clear()
      this.itemHolder.clear()
      for (const entry of model.items) place(entry)
    }
    for (const snap of this.snaps.values()) snap.collections.clear()
    this.collectionHolder.clear()
    for (const collection of model.collections) {
      const person = collectionPlaces.get(collection.id)!
      this.collectionHolder.set(collection.id, person)
      this.snaps.get(person)!.collections.set(collection.id, collection)
    }
    if (model.spaces) {
      this.spaceHolder.clear()
      for (const snap of this.snaps.values()) snap.spaces = []
      for (const space of model.spaces) {
        const person = spacePlaces.get(space.id)!
        this.spaceHolder.set(space.id, person)
        this.snaps.get(person)!.spaces.push(space)
      }
    }
    for (const [id, others] of this.stale) for (const person of others) if (this.itemHolder.get(id) !== person) this.snaps.get(person)?.items.delete(id)
    this.stale.clear()
  }
}
