// The first owner's library, rebuilt from their own part only (dev-docs/plans/SERVER-MODE-SPEC.md 1.4). Before the split the folder's
// one library held every person's changes in its history; a device must never sync that. So once, at the start: what members hold moves
// to their libraries, then a fresh library (new library id, replica and actor) is described from what the first owner has now, checked,
// and made the folder's active library. The old records stay on disk, listed as retired and never offered to any device.
// conversion.jsonl records each step; a stop at any point is picked up again, and a half-written fresh library is thrown away and
// written again (nothing is ever applied twice to the same library).
import fs from 'node:fs/promises'
import path from 'node:path'
import type {Space} from '../../shared/library.js'
import {ensureRecordsTree, openKeepfinFolder, recordsDir, recordsPath, writeFolderJson, type FolderLibrary, type KeepfinFolder} from '../store/keepfinFolder.js'
import type {OpDraft} from '../store/mapping.js'
import {LibrarySession, type StoreLibraryDeps} from '../store/persistence.js'
import {loadProfiles, profileDir, setProfileLibrary} from '../store/profiles.js'
import type {PersonalCarry} from './carry.js'
import type {LibraryEntry, PersistedLibrary} from './index.js'
import {newRecord, PersonLibraries, PRIMARY_PART, readRegistry, writeRegistry, type PersonLibraryRecord} from './personLibraries.js'

export type ConvertDeps = {
  /** The device folder (profiles.json, the state of each library's actor). */
  deviceDir: string
  /** libraries.json */
  registryFile: string
  /** conversion.jsonl */
  journalFile: string
  store: {newId(): string; now(): number; appVersion?: string}
  primaryId(): string
  ownerOf(spaceId: string | undefined): string
  /** Everyone but the first owner who has been seen on this server. */
  others(): string[]
  nameOf?(personId: string): string | undefined
  carry?: PersonalCarry
  log(level: 'info' | 'warn' | 'error', line: string): void
  /** Tests stop the run at a named point, as a crash would. */
  fault?(point: string): void | Promise<void>
  /** Items written to the fresh library at a time. */
  batch?: number
}

type Ref = {libraryId: string; replicaId: string; actorId: string; records: string}
type Line =
  | {step: 'start'; run: string; at: string; profileId: string; old: Ref; fresh: PersonLibraryRecord}
  | {step: 'moved' | 'profile' | 'folder' | 'tidied' | 'done'; run: string}
  | {step: 'batch'; run: string; n: number; of: number}
  | {step: 'described'; run: string; items: number; collections: number; spaces: number}

const BATCH = 2000
const ART = /\.(jpg|png|webp)$/

async function readJournal(file: string): Promise<Line[]> {
  const text = await fs.readFile(file, 'utf8').catch(() => '')
  const out: Line[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line) as Line)
    } catch {
      // a line cut short by a crash is the one that never happened
    }
  }
  return out
}

async function append(file: string, line: Line): Promise<void> {
  await fs.mkdir(path.dirname(file), {recursive: true})
  const handle = await fs.open(file, 'a')
  try {
    await handle.write(`${JSON.stringify(line)}\n`)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** The run that is not finished (its start line and the steps after it), if any. */
function unfinished(lines: Line[]): {start: Extract<Line, {step: 'start'}>; steps: Set<string>} | undefined {
  const at = lines.map((line) => line.step).lastIndexOf('start')
  if (at < 0) return undefined
  const start = lines[at] as Extract<Line, {step: 'start'}>
  const steps = new Set(lines.slice(at + 1).filter((line) => line.run === start.run).map((line) => line.step))
  return steps.has('done') ? undefined : {start, steps}
}

/** Runs the conversion if it is due. Leaves the server on the old library, with an ERROR line, when it fails. */
export async function sanitizePrimary(deps: ConvertDeps): Promise<'skipped' | 'converted' | 'failed'> {
  try {
    return await run(deps)
  } catch (error) {
    deps.log('error', `the first owner's library could not be rebuilt; the server goes on with the library it had: ${error instanceof Error ? error.message : String(error)}`)
    return 'failed'
  }
}

async function run(deps: ConvertDeps): Promise<'skipped' | 'converted'> {
  const registry = await readRegistry(deps.registryFile)
  if (registry.primarySanitized) return 'skipped'
  const profiles = await loadProfiles(deps.deviceDir)
  const profile = profiles?.profiles.find((entry) => entry.id === profiles.current)
  if (!profile) return 'skipped'
  const lines = await readJournal(deps.journalFile)
  let current = unfinished(lines)
  if (!current && !deps.others().length && !Object.keys(registry.libraries).length) {
    // nobody else has ever been here: the library's history is the first owner's alone
    registry.primarySanitized = true
    await writeRegistry(deps.registryFile, registry)
    deps.log('info', "the first owner's library holds nobody else's changes: nothing to separate")
    return 'skipped'
  }
  const opened = await openKeepfinFolder(profile.folder)
  if (!opened.ok) throw new Error(`the Keepfin folder cannot be opened (${opened.reason})`)
  if (!current) {
    const start: Extract<Line, {step: 'start'}> = {
      step: 'start',
      run: deps.store.newId(),
      at: new Date().toISOString(),
      profileId: profile.id,
      old: {libraryId: opened.folder.libraryId, replicaId: opened.folder.replicaId, actorId: profile.actorId, records: opened.folder.records ?? ''},
      fresh: newRecord(),
    }
    await append(deps.journalFile, start)
    current = {start, steps: new Set()}
    deps.log('info', `rebuilding the first owner's library from their part only (run ${start.run})`)
  } else deps.log('info', `picking up the rebuild of the first owner's library again (run ${current.start.run})`)
  await deps.fault?.('started')
  const {start, steps} = current
  const note = async (line: Line) => {
    await append(deps.journalFile, line)
    steps.add(line.step)
    await deps.fault?.(line.step)
  }

  if (!steps.has('described')) await describe(deps, opened.folder, profile.actorId, start, note)
  const root = opened.folder.root
  try {
    if (!steps.has('folder')) {
      // written again on every pass: a stop between the two writes is the case to survive
      await setProfileLibrary(deps.deviceDir, profile.id, {libraryId: start.fresh.libraryId, actorId: start.fresh.actorId})
      await note({step: 'profile', run: start.run})
      await switchFolder(root, start)
      await note({step: 'folder', run: start.run})
    }
  } catch (error) {
    // the profile and the folder must name the same library: while the folder is not switched the profile goes back
    if (!steps.has('folder')) {
      await setProfileLibrary(deps.deviceDir, profile.id, {libraryId: start.old.libraryId, actorId: start.old.actorId})
    }
    throw error
  }
  if (!steps.has('tidied')) {
    await setAsideCaches(profileDir(deps.deviceDir, start.profileId), start.run)
    await note({step: 'tidied', run: start.run})
  }
  const latest = await readRegistry(deps.registryFile)
  latest.primarySanitized = true
  if (!latest.retired?.some((one) => one.libraryId === start.old.libraryId)) (latest.retired ??= []).push({...start.old, retiredAt: new Date().toISOString(), reason: 'sanitized'})
  await writeRegistry(deps.registryFile, latest)
  await note({step: 'done', run: start.run})
  const total = await countOf(deps, start)
  deps.log('info', `the first owner's library was rebuilt: ${total.items} items, ${total.collections} collections, ${total.spaces} spaces; the old records are kept and not used again`)
  return 'converted'
}

async function countOf(deps: ConvertDeps, start: Extract<Line, {step: 'start'}>): Promise<{items: number; collections: number; spaces: number}> {
  const lines = await readJournal(deps.journalFile)
  const found = lines.find((line): line is Extract<Line, {step: 'described'}> => line.step === 'described' && line.run === start.run)
  return {items: found?.items ?? 0, collections: found?.collections ?? 0, spaces: found?.spaces ?? 0}
}

// ------------------------------------------------------------------ the move and the fresh library

async function describe(deps: ConvertDeps, folder: KeepfinFolder, actorId: string, start: Extract<Line, {step: 'start'}>, note: (line: Line) => Promise<void>) {
  const primaryId = deps.primaryId()
  const memberStore: StoreLibraryDeps = {deviceDir: deps.deviceDir, ...deps.store}
  const oldSession = await LibrarySession.open(folder, actorId, {...memberStore, profileDir: profileDir(deps.deviceDir, start.profileId)})
  let libs: PersonLibraries | undefined
  try {
    libs = await PersonLibraries.open(
      {
        file: deps.registryFile,
        folder,
        primary: oldSession,
        store: memberStore,
        isPrimary: (id) => id === primaryId,
        primaryId: () => primaryId,
        carry: deps.carry,
        ownerOf: (spaceId) => deps.ownerOf(spaceId),
        nameOf: deps.nameOf,
        log: (level, _area, line) => deps.log(level, line),
      },
      deps.others(),
    )
    // what members hold moves to their libraries first (their favorites and plays go with it), so the first owner's part is all that is left
    const model = await libs.partition.load()
    const members = model.items.filter((entry) => deps.ownerOf(entry.space) !== primaryId)
    await libs.moveToOwners(() => libs!.partition.save(model))
    await copyMovedArt(folder, libs, members)
    await note({step: 'moved', run: start.run})

    const whole = await oldSession.load()
    const part = ownPart(whole, libs, primaryId, deps)
    const counts = await write(deps, folder, start, part, oldSession, note)
    await note({step: 'described', run: start.run, ...counts})
    return counts
  } finally {
    await libs?.close()
    await oldSession.close().catch(() => undefined)
  }
}

function ownPart(whole: PersistedLibrary, libs: PersonLibraries, primaryId: string, deps: ConvertDeps): PersistedLibrary {
  const spaces = (whole.spaces ?? []).filter((space) => deps.ownerOf(space.id) === primaryId)
  return {
    items: whole.items.filter((entry) => entry.managed !== false && deps.ownerOf(entry.space) === primaryId),
    collections: whole.collections.filter((list) => libs.partition.personOfCollection(list) === PRIMARY_PART),
    spaces,
    routes: whole.routes,
  }
}

/** The artwork of items that moved to a member goes with them (artwork is kept in each library's own records). */
async function copyMovedArt(folder: KeepfinFolder, libs: PersonLibraries, moved: LibraryEntry[]): Promise<void> {
  const from = path.join(recordsDir(folder), 'art')
  const names = new Map((await fs.readdir(from).catch(() => [] as string[])).map((name) => [name.replace(ART, ''), name]))
  for (const entry of moved) {
    const name = names.get(entry.id)
    const owner = libs.partition.ownerOfItem(entry.id)
    if (!name || !owner || owner === PRIMARY_PART) continue
    const to = libs.recordsOf(owner)
    if (!to) continue
    const target = path.join(recordsPath(folder.root, to), 'art', name)
    await fs.mkdir(path.dirname(target), {recursive: true})
    await fs.copyFile(path.join(from, name), target).catch(() => undefined)
  }
}

async function write(deps: ConvertDeps, folder: KeepfinFolder, start: Extract<Line, {step: 'start'}>, part: PersistedLibrary, old: LibrarySession, note: (line: Line) => Promise<void>) {
  const {fresh} = start
  const scratch = path.join(deps.deviceDir, 'conversion', start.run)
  // a half-written fresh library from a stopped run is never continued: it was never in use, so it is written again whole
  await fs.rm(recordsPath(folder.root, fresh.records), {recursive: true, force: true})
  await fs.rm(scratch, {recursive: true, force: true})
  await ensureRecordsTree(recordsPath(folder.root, fresh.records))
  const target: KeepfinFolder = {root: folder.root, format: 2, createdAt: folder.createdAt, libraryId: fresh.libraryId, replicaId: fresh.replicaId, records: fresh.records}
  const storeDeps: StoreLibraryDeps = {deviceDir: deps.deviceDir, ...deps.store, profileDir: scratch}
  const session = await LibrarySession.open(target, fresh.actorId, storeDeps)
  const spaces = part.spaces as Space[]
  const entries = new Map(part.items.map((entry) => [entry.id, entry]))
  const ids = [...entries.keys()]
  const size = deps.batch ?? BATCH
  try {
    await session.load()
    await session.save({items: [], collections: [], spaces, routes: part.routes})
    const batches = Math.ceil(ids.length / size)
    for (let n = 0; n < batches; n++) {
      const slice = ids.slice(n * size, (n + 1) * size)
      await session.save({items: [], collections: [], spaces, routes: part.routes, touched: {ids: slice, entry: (id) => entries.get(id), all: () => []}})
      await session.idle()
      await note({step: 'batch', run: start.run, n: n + 1, of: batches})
    }
    await session.applyDrafts(await revisionsOf(old, ids))
    // the playlists come last: they name items that exist by now
    await session.save({items: [], collections: part.collections, spaces, routes: part.routes, touched: {ids: [], entry: () => undefined, all: () => []}})
    await session.idle()
    await copyArt(folder, target, ids)
  } finally {
    await session.close()
  }
  await verify(target, fresh.actorId, storeDeps, part, ids)
  return {items: ids.length, collections: part.collections.length, spaces: spaces.length}
}

/** Each item's recorded content (hash and size) goes into the fresh library, so nothing is hashed again. */
async function revisionsOf(old: LibrarySession, ids: string[]): Promise<OpDraft[]> {
  const drafts: OpDraft[] = []
  for (let from = 0; from < ids.length; from += 1000) {
    const part = await old.store.viewsFor({all: false, items: ids.slice(from, from + 1000), playlists: [], spaces: [], sets: [], places: [], profile: false, findings: false})
    for (const view of part.items) for (const head of view.heads) drafts.push({kind: 'item.revise', body: {item: view.id, content: head.content, size: head.size, parents: []}})
  }
  return drafts
}

async function copyArt(from: KeepfinFolder, to: KeepfinFolder, ids: string[]): Promise<void> {
  const source = path.join(recordsDir(from), 'art')
  const wanted = new Set(ids)
  for (const name of await fs.readdir(source).catch(() => [] as string[])) {
    if (!wanted.has(name.replace(ART, ''))) continue
    const target = path.join(recordsDir(to), 'art', name)
    await fs.mkdir(path.dirname(target), {recursive: true})
    await fs.copyFile(path.join(source, name), target)
  }
}

/** The fresh library is read back and must hold exactly what was described. Anything else and nothing is switched. */
async function verify(target: KeepfinFolder, actorId: string, storeDeps: StoreLibraryDeps, part: PersistedLibrary, ids: string[]): Promise<void> {
  const record = await LibrarySession.open(target, actorId, storeDeps)
  try {
    const read = await record.model()
    const same = (a: Iterable<string>, b: Iterable<string>) => [...new Set(a)].sort().join('|') === [...new Set(b)].sort().join('|')
    if (!same(read.items.map((entry) => entry.id), ids)) throw new Error('the rebuilt library does not hold the same items')
    if (!same(read.collections.map((list) => list.id), part.collections.map((list) => list.id))) throw new Error('the rebuilt library does not hold the same playlists')
    if (!same(read.spaces.map((space) => space.id), (part.spaces ?? []).map((space) => space.id))) throw new Error('the rebuilt library does not hold the same spaces')
    const favourites = (list: Iterable<LibraryEntry>) => [...list].filter((entry) => entry.favorite).map((entry) => entry.id)
    if (!same(favourites(read.items), favourites(part.items))) throw new Error('the rebuilt library does not hold the same favorites')
  } finally {
    await record.close()
  }
}

// ------------------------------------------------------------------ switching

async function switchFolder(root: string, start: Extract<Line, {step: 'start'}>): Promise<void> {
  const opened = await openKeepfinFolder(root)
  if (!opened.ok) throw new Error(`the Keepfin folder cannot be opened (${opened.reason})`)
  const {fresh} = start
  if (opened.folder.libraryId === fresh.libraryId && opened.folder.records === fresh.records) return
  const known: FolderLibrary[] = opened.folder.libraries ?? [{libraryId: opened.folder.libraryId, replicaId: opened.folder.replicaId, records: opened.folder.records ?? '', role: 'active'}]
  const libraries: FolderLibrary[] = known.map((one) => (one.role === 'active' ? {...one, role: 'previous' as const} : one))
  libraries.push({libraryId: fresh.libraryId, replicaId: fresh.replicaId, records: fresh.records, role: 'active', since: new Date().toISOString()})
  await writeFolderJson(root, {format: 2, libraryId: fresh.libraryId, replicaId: fresh.replicaId, createdAt: opened.folder.createdAt, records: fresh.records, libraries})
  const back = await openKeepfinFolder(root)
  if (!back.ok || back.folder.libraryId !== fresh.libraryId || back.folder.records !== fresh.records) throw new Error('the Keepfin folder did not take the switch')
}

/** What the old library left in this device's profile (unwritten ops, the cache, the state database) is set aside, not deleted. */
async function setAsideCaches(profile: string, run: string): Promise<void> {
  const backup = path.join(profile, 'merge-backup', `convert-${run}`)
  for (const name of ['outbox', 'cache', 'state']) {
    const from = path.join(profile, name)
    const to = path.join(backup, name)
    if (!(await fs.stat(from).then(() => true, () => false)) || (await fs.stat(to).then(() => true, () => false))) continue
    await fs.mkdir(backup, {recursive: true})
    await fs.rename(from, to)
  }
}
