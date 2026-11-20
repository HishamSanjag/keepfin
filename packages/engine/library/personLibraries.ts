// One library per person on a Keepfin Server (dev-docs/plans/SERVER-MODE-SPEC.md 1.2). The first owner's library is the folder's own;
// everyone else gets a library of their own in the same Keepfin folder (`libraries/<id>`), listed in a small registry file.
// The index reads and writes all of them through one PartitionedPersistence, so each space's things land with the space's owner.
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import {createKeepfinFolder, ensureRecordsTree, openKeepfinFolder, recordsDir, recordsPath, type KeepfinFolder} from '../store/keepfinFolder.js'
import {LibrarySession, type StoreLibraryDeps} from '../store/persistence.js'
import type {Collection} from '../../shared/library.js'
import type {LibraryEntry, LibraryPersistence} from './index.js'
import type {PersonalCarry} from './carry.js'
import {PartitionedPersistence} from './partition.js'

/** The part that holds the first owner's library, whoever the first owner turns out to be. */
export const PRIMARY_PART = 'primary'

/**
 * One person's library as the registry keeps it: enough to open it again. A removed person's record stays on disk, never opened again.
 * Format 2 (
oot set) is a Keepfin folder of its own at <media>/<root> (people/<id>); a record without 
oot is the first build's,
 * a library in the media folder's records (libraries/<id>) that convertMembers.ts moves once.
 */
export type PersonLibraryRecord = {libraryId: string; replicaId: string; actorId: string; records: string; createdAt: string; removedAt?: string; root?: string; format?: 2}
/** A library that is kept but never used again: the first owner's from before the split, a removed person's replaced by a new one, or a member's from before it had its own folder. */
export type RetiredLibrary = {libraryId: string; replicaId: string; actorId: string; records: string; retiredAt: string; reason: 'sanitized' | 'replaced' | 'rerooted'; personId?: string}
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
  /** Whether the space has a recorded owner. Absent: every space does (the library that holds it never decides). */
  hasOwner?(spaceId: string): boolean
  /** Records the owner of a space that arrived in a person's library without one. */
  claim?(spaceId: string, personId: string): void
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
      ownerOf: (spaceId) => this.partOfSpace(spaceId),
      spaceSeen: (spaceId, part) => this.claimIfNew(spaceId, part),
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
      registry.libraries[id] = newMemberRecord(id)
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

  /** The part a space belongs to: its recorded owner's, else the one that holds it, else the first owner's. */
  private partOfSpace(spaceId: string | undefined): string {
    if (spaceId === undefined || !this.deps.hasOwner || this.deps.hasOwner(spaceId)) return this.keyOf(this.deps.ownerOf(spaceId))
    return this.partition.holderOfSpace(spaceId) ?? PRIMARY_PART
  }

  /** A space that showed up in a member's library with no owner recorded (a device made it) is theirs from now on, so sharing works. */
  private claimIfNew(spaceId: string, part: string): void {
    if (part === PRIMARY_PART || !this.deps.claim || !this.deps.hasOwner || this.deps.hasOwner(spaceId)) return
    this.deps.claim(spaceId, part)
    this.deps.log?.('info', 'library', `space ${spaceId} arrived in the library of "${this.deps.nameOf?.(part) ?? part}": recorded as theirs`)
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
      record = this.registry.libraries[key] = newMemberRecord(key)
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

  /** The folder a part's library keeps its records (ops, art, ...) in. */
  recordsDirOf(part: string): string | undefined {
    if (part === PRIMARY_PART) return recordsDir(this.deps.folder)
    const record = this.registry.libraries[part]
    return record && recordsPath(rootOfRecord(this.deps.folder.root, record) ?? this.deps.folder.root, record.records)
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
  async retire(personId: string): Promise<boolean> {
    const key = this.keyOf(personId)
    const record = this.registry.libraries[key]
    const session = this.sessions.get(key)
    if (key === PRIMARY_PART || !record || record.removedAt) return false
    const name = this.deps.nameOf?.(personId) ?? personId
    if (!this.partition.removePart(key)) {
      this.deps.log?.('warn', 'library', `the library of "${name}" still holds ${JSON.stringify(this.partition.holding(key))}, so it stays open`)
      return false
    }
    this.sessions.delete(key)
    await session?.close().catch((error) => this.deps.log?.('error', 'library', `the library of "${name}" did not close cleanly: ${error instanceof Error ? error.message : String(error)}`))
    record.removedAt = new Date().toISOString()
    await writeJsonAtomic(this.deps.file, this.registry)
    this.deps.log?.('info', 'library', `library of "${name}" closed after their removal (its records are kept)`)
    return true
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

/** A member's library in the format with a folder of its own: `<media>/people/<id>` holds its files and its records. */
export const newMemberRecord = (personId: string): PersonLibraryRecord => ({...newRecord(), records: '', root: `people/${personId}`, format: 2})

/** The absolute folder of a format-2 record. */
export const rootOfRecord = (media: string, record: {root?: string}): string | undefined => (record.root ? path.join(media, ...record.root.split('/')) : undefined)

/** Opens (and the first time creates) the Keepfin folder of a format-2 record. */
async function openOwnFolder(root: string, record: PersonLibraryRecord): Promise<KeepfinFolder> {
  let opened = await openKeepfinFolder(root)
  if (!opened.ok && (opened.reason === 'missing' || opened.reason === 'not-a-keepfin-folder')) {
    await createKeepfinFolder(root, {libraryId: record.libraryId, replicaId: record.replicaId, now: record.createdAt})
    opened = await openKeepfinFolder(root)
  }
  if (!opened.ok) throw new Error(`the folder ${root} cannot be used as a library (${opened.reason})`)
  if (opened.folder.libraryId !== record.libraryId) throw new Error(`the folder ${root} belongs to another library`)
  await ensureRecordsTree(recordsDir(opened.folder))
  return opened.folder
}

export async function openSession(deps: PersonLibrariesDeps, record: PersonLibraryRecord): Promise<LibrarySession> {
  const own = rootOfRecord(deps.folder.root, record)
  if (own) return LibrarySession.open(await openOwnFolder(own, record), record.actorId, deps.store)
  const {root, format, createdAt} = deps.folder
  await ensureRecordsTree(recordsPath(root, record.records))
  const folder: KeepfinFolder = {root, format, createdAt, libraryId: record.libraryId, replicaId: record.replicaId, records: record.records}
  return LibrarySession.open(folder, record.actorId, deps.store)
}