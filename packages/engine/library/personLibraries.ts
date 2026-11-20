// One library per person on a Keepfin Server (dev-docs/plans/SERVER-MODE-SPEC.md 1.2). The first owner's library is the folder's own;
// everyone else gets a library of their own in the same Keepfin folder (`libraries/<id>`), listed in a small registry file.
// The index reads and writes all of them through one PartitionedPersistence, so each space's things land with the space's owner.
import {randomUUID} from 'node:crypto'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import {ensureRecordsTree, recordsPath, type KeepfinFolder} from '../store/keepfinFolder.js'
import {LibrarySession, type StoreLibraryDeps} from '../store/persistence.js'
import type {Collection} from '../../shared/library.js'
import type {LibraryEntry, LibraryPersistence} from './index.js'
import type {PersonalCarry} from './carry.js'
import {PartitionedPersistence} from './partition.js'

/** The part that holds the first owner's library, whoever the first owner turns out to be. */
export const PRIMARY_PART = 'primary'

/** One person's library as the registry keeps it: enough to open it again. A removed person's record stays on disk, never opened again. */
export type PersonLibraryRecord = {libraryId: string; replicaId: string; actorId: string; records: string; createdAt: string; removedAt?: string}
/** A library that is kept but never used again: the first owner's from before the split, or a removed person's replaced by a new one. */
export type RetiredLibrary = {libraryId: string; replicaId: string; actorId: string; records: string; retiredAt: string; reason: 'sanitized' | 'replaced'; personId?: string}
export type Registry = {version: 1; libraries: Record<string, PersonLibraryRecord>; /** The first owner's library was rebuilt from their part only (convert.ts). */ primarySanitized?: boolean; retired?: RetiredLibrary[]}

export type PersonLibrariesDeps = {
  /** libraries.json */
  file: string
  /** The Keepfin folder the first owner's library is active in. */
  folder: KeepfinFolder
  /** The first owner's library (the folder's own session). */
  primary: LibraryPersistence
  store: StoreLibraryDeps
  isPrimary(personId: string): boolean
  /** The first owner's person id (what the part key PRIMARY_PART stands for). */
  primaryId(): string
  /** Moves a person's own favorites and plays between the library entries and the state files when an item changes library. */
  carry?: PersonalCarry
  /** Who owns a space (the first owner when it has no record). */
  ownerOf(spaceId: string | undefined): string
  nameOf?(personId: string): string | undefined
  log?(level: 'info' | 'warn' | 'error', area: 'library', line: string): void
}

/** What a person's view asks about ownership: whose library an item or playlist belongs in. */
export interface LibraryOwnership {
  ownsItem(personId: string, item: LibraryEntry): boolean
  ownsList(personId: string, list: Collection): boolean
  /** A playlist the person just made: it goes into their library. */
  adoptList(personId: string, id: string): void
}

const emptyRegistry = (): Registry => ({version: 1, libraries: {}})

export async function readRegistry(file: string): Promise<Registry> {
  const registry = (await readJson<Registry>(file).catch(() => undefined)) ?? emptyRegistry()
  if (!registry.libraries || typeof registry.libraries !== 'object') registry.libraries = {}
  return registry
}

export const writeRegistry = (file: string, registry: Registry) => writeJsonAtomic(file, registry)

export class PersonLibraries implements LibraryOwnership {
  readonly partition: PartitionedPersistence
  private readonly opening = new Map<string, Promise<void>>()
  /** New playlists, by the part that keeps them (their id is only known once the index has made them). */
  private readonly listOwners = new Map<string, string>()

  private constructor(
    private readonly deps: PersonLibrariesDeps,
    private readonly registry: Registry,
    private readonly sessions: Map<string, LibrarySession>,
  ) {
    const personOf = (part: string) => (part === PRIMARY_PART ? deps.primaryId() : part)
    this.partition = new PartitionedPersistence({
      parts: [{personId: PRIMARY_PART, persistence: deps.primary}, ...[...sessions].map(([personId, persistence]) => ({personId, persistence}))],
      ownerOf: (spaceId) => this.keyOf(deps.ownerOf(spaceId)),
      primary: PRIMARY_PART,
      collectionOwner: (collection) => this.listOwners.get(collection.id),
      onMove: deps.carry && ((entry, from, to) => deps.carry!.move(entry, personOf(from), personOf(to))),
      beforeMovesWritten: () => deps.carry?.flush(),
      movesDone: () => deps.carry?.settle(),
    })
  }

  /** Opens the registry and every library in it that is still in use, and makes one for each of [people] that has none yet. */
  static async open(deps: PersonLibrariesDeps, people: string[]): Promise<PersonLibraries> {
    const registry = await readRegistry(deps.file)
    const live = (id: string) => !!registry.libraries[id] && !registry.libraries[id].removedAt
    const wanted = [...new Set([...Object.keys(registry.libraries).filter(live), ...people.filter((id) => !deps.isPrimary(id))])]
    let created = false
    for (const id of wanted) {
      if (live(id)) continue
      retireRecord(registry, id)
      registry.libraries[id] = newRecord()
      created = true
      deps.log?.('info', 'library', `library created for "${deps.nameOf?.(id) ?? id}"`)
    }
    // written before the first use: a record never points at a library nobody wrote down
    if (created) await writeJsonAtomic(deps.file, registry)
    const opened = new Map<string, LibrarySession>()
    for (const id of wanted) opened.set(id, await openSession(deps, registry.libraries[id]))
    return new PersonLibraries(deps, registry, opened)
  }

  private keyOf(personId: string): string {
    return this.deps.isPrimary(personId) ? PRIMARY_PART : personId
  }

  /** Makes (or reopens) a person's library the first time they are seen; safe to call on every request. */
  ensure(personId: string): Promise<void> {
    const key = this.keyOf(personId)
    if (key === PRIMARY_PART || this.sessions.has(key)) return Promise.resolve()
    const running = this.opening.get(key)
    if (running) return running
    const work = this.add(key).finally(() => void this.opening.delete(key))
    this.opening.set(key, work)
    return work
  }

  private async add(key: string): Promise<void> {
    let record = this.registry.libraries[key]
    const fresh = !record || !!record.removedAt
    if (fresh) {
      retireRecord(this.registry, key)
      record = this.registry.libraries[key] = newRecord()
      await writeJsonAtomic(this.deps.file, this.registry)
    }
    const session = await openSession(this.deps, record)
    await this.partition.addPart({personId: key, persistence: session})
    this.sessions.set(key, session)
    if (fresh) this.deps.log?.('info', 'library', `library created for "${this.deps.nameOf?.(key) ?? key}"`)
  }

  // ------------------------------------------------------------------ what the views ask

  ownsItem(personId: string, item: LibraryEntry): boolean {
    return this.partition.ownerOfSpace(item.space) === this.keyOf(personId)
  }

  ownsList(personId: string, list: Collection): boolean {
    return this.partition.personOfCollection(list) === this.keyOf(personId)
  }

  adoptList(personId: string, id: string): void {
    this.listOwners.set(id, this.keyOf(personId))
  }

  // ------------------------------------------------------------------ start-up move and close

  /** Moves whatever a library holds for someone else into its owner's library: [saveAll] is one full save of the index (new copy first). */
  async moveToOwners(saveAll: () => Promise<void>): Promise<void> {
    const left = this.partition.misplaced()
    if (!left.items && !left.collections && !left.spaces) return
    try {
      await saveAll()
    } catch (error) {
      this.deps.log?.('error', 'library', `the move to the owners' libraries failed (nothing was removed from where it was): ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    this.deps.log?.('info', 'library', `moved ${left.items} items, ${left.collections} collections, ${left.spaces} spaces to their owners' libraries`)
  }

  /** The records root of a part's library (below .keepfin/). */
  recordsOf(part: string): string | undefined {
    return part === PRIMARY_PART ? this.deps.folder.records : this.registry.libraries[part]?.records
  }

  /** A person's open library (not the first owner's: that is the folder's own session). */
  sessionOf(personId: string): LibrarySession | undefined {
    return this.sessions.get(this.keyOf(personId))
  }

  /** Everyone who has a library here: the first owner and each person whose library is still in use. */
  people(): string[] {
    return [this.deps.primaryId(), ...Object.keys(this.registry.libraries).filter((id) => !this.registry.libraries[id].removedAt)]
  }

  /**
   * A removed person's library is closed and marked removed (its records stay on disk and are never opened again). Their things were
   * deleted or moved to someone else and written already ([flush] before this); a library that still holds something stays open.
   */
  async retire(personId: string): Promise<void> {
    const key = this.keyOf(personId)
    const record = this.registry.libraries[key]
    const session = this.sessions.get(key)
    if (key === PRIMARY_PART || !record || record.removedAt) return
    const name = this.deps.nameOf?.(personId) ?? personId
    if (!this.partition.removePart(key)) {
      this.deps.log?.('warn', 'library', `the library of "${name}" still holds ${JSON.stringify(this.partition.holding(key))}, so it stays open`)
      return
    }
    this.sessions.delete(key)
    await session?.close().catch((error) => this.deps.log?.('error', 'library', `the library of "${name}" did not close cleanly: ${error instanceof Error ? error.message : String(error)}`))
    record.removedAt = new Date().toISOString()
    await writeJsonAtomic(this.deps.file, this.registry)
    this.deps.log?.('info', 'library', `library of "${name}" closed after their removal (its records are kept)`)
  }

  /** Closes everyone's library but the first owner's (the folder closes that one). */
  async close(): Promise<void> {
    await Promise.all([...this.sessions.values()].map((session) => session.close().catch((error) => this.deps.log?.('error', 'library', `a library did not close cleanly: ${error instanceof Error ? error.message : String(error)}`))))
    this.sessions.clear()
  }
}

/** A removed person's record that is replaced by a new one is kept in the retired list. */
function retireRecord(registry: Registry, personId: string): void {
  const old = registry.libraries[personId]
  if (!old?.removedAt) return
  const {libraryId, replicaId, actorId, records, removedAt} = old
  ;(registry.retired ??= []).push({libraryId, replicaId, actorId, records, retiredAt: removedAt, reason: 'replaced', personId})
}

export const newRecord = (): PersonLibraryRecord => {
  const libraryId = randomUUID()
  return {libraryId, replicaId: randomUUID(), actorId: randomUUID(), records: `libraries/${libraryId}`, createdAt: new Date().toISOString()}
}

export async function openSession(deps: PersonLibrariesDeps, record: PersonLibraryRecord): Promise<LibrarySession> {
  const {root, format, createdAt} = deps.folder
  await ensureRecordsTree(recordsPath(root, record.records))
  const folder: KeepfinFolder = {root, format, createdAt, libraryId: record.libraryId, replicaId: record.replicaId, records: record.records}
  return LibrarySession.open(folder, record.actorId, deps.store)
}
