// A member's library moved into a folder of its own (dev-docs/plans/SERVER-MODE-SPEC.md 1.1, correction of 2026-11-20). The first build
// kept every member's records in the media folder (`libraries/<id>`), so their paths were relative to the media folder. Now each member is
// a Keepfin folder at `<media>/people/<id>` and paths are relative to it. Files stay where they are. Once per member, journaled: a stop at
// any step is picked up again, a half-written new library is thrown away and written again, and a batch never applies twice.
import fs from 'node:fs/promises'
import path from 'node:path'
import {createKeepfinFolder, ensureRecordsTree, openKeepfinFolder, recordsDir, type KeepfinFolder} from '../store/keepfinFolder.js'
import {LibrarySession, type StoreLibraryDeps} from '../store/persistence.js'
import type {Space} from '../../shared/library.js'
import {copyArt, revisionsOf, verify} from './convert.js'
import type {PersistedLibrary} from './index.js'
import {newMemberRecord, readRegistry, rootOfRecord, writeRegistry, type PersonLibraryRecord} from './personLibraries.js'

export type ConvertMembersDeps = {
  deviceDir: string
  /** The media folder (the Keepfin folder the first owner's library lives in). */
  media: string
  registryFile: string
  journalFile: string
  store: {newId(): string; now(): number; appVersion?: string}
  nameOf?(personId: string): string | undefined
  log(level: 'info' | 'warn' | 'error', line: string): void
  /** Tests stop the run at a named point, as a crash would. */
  fault?(point: string): void | Promise<void>
  batch?: number
}

type Line =
  | {step: 'start'; run: string; personId: string; old: PersonLibraryRecord; fresh: PersonLibraryRecord}
  | {step: 'described'; run: string; items: number; collections: number; spaces: number; left: number}
  | {step: 'batch'; run: string; n: number; of: number}
  | {step: 'switched' | 'done'; run: string}

type Start = Extract<Line, {step: 'start'}>
const BATCH = 2000

async function readJournal(file: string): Promise<Line[]> {
  const out: Line[] = []
  for (const line of (await fs.readFile(file, 'utf8').catch(() => '')).split('\n')) {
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

/** The run of a person that is not finished (its start line and the steps after it). */
function unfinished(lines: Line[], personId: string): {start: Start; steps: Set<string>} | undefined {
  const at = lines.map((line) => (line.step === 'start' && line.personId === personId ? 1 : 0)).lastIndexOf(1)
  if (at < 0) return undefined
  const start = lines[at] as Start
  const steps = new Set(lines.slice(at + 1).filter((line) => line.run === start.run).map((line) => line.step))
  return steps.has('done') ? undefined : {start, steps}
}

const inside = (root: string, file: string) => {
  const relative = path.relative(root, file)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/** Moves every member library that is not yet in a folder of its own. A failure leaves that member on the library they had, with an ERROR line. */
export async function convertMembers(deps: ConvertMembersDeps): Promise<number> {
  const registry = await readRegistry(deps.registryFile)
  const due = Object.entries(registry.libraries).filter(([, record]) => !record.root && !record.removedAt).map(([id]) => id)
  let done = 0
  for (const personId of due) {
    try {
      await convertOne(deps, personId)
      done++
    } catch (error) {
      deps.log('error', `the library of "${deps.nameOf?.(personId) ?? personId}" could not be moved into their own folder; it stays as it was: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return done
}

async function convertOne(deps: ConvertMembersDeps, personId: string): Promise<void> {
  const lines = await readJournal(deps.journalFile)
  let current = unfinished(lines, personId)
  const who = deps.nameOf?.(personId) ?? personId
  if (!current) {
    const old = (await readRegistry(deps.registryFile)).libraries[personId]
    const start: Start = {step: 'start', run: deps.store.newId(), personId, old, fresh: newMemberRecord(personId)}
    await append(deps.journalFile, start)
    current = {start, steps: new Set()}
    deps.log('info', `moving the library of "${who}" into their own folder (run ${start.run})`)
  } else deps.log('info', `picking up the move of the library of "${who}" again (run ${current.start.run})`)
  const {start, steps} = current
  const note = async (line: Line) => {
    await append(deps.journalFile, line)
    steps.add(line.step)
    await deps.fault?.(line.step)
  }
  await deps.fault?.('started')
  if (!steps.has('described')) await describe(deps, start, who, note)
  if (!steps.has('switched')) {
    const registry = await readRegistry(deps.registryFile)
    const record = registry.libraries[personId]
    if (record && record.libraryId !== start.fresh.libraryId) {
      const {libraryId, replicaId, actorId, records} = record
      if (!registry.retired?.some((one) => one.libraryId === libraryId)) (registry.retired ??= []).push({libraryId, replicaId, actorId, records, retiredAt: new Date().toISOString(), reason: 'rerooted', personId})
      registry.libraries[personId] = {...start.fresh, createdAt: record.createdAt}
      await writeRegistry(deps.registryFile, registry)
    }
    await note({step: 'switched', run: start.run})
  }
  await note({step: 'done', run: start.run})
  const found = (await readJournal(deps.journalFile)).find((line): line is Extract<Line, {step: 'described'}> => line.step === 'described' && line.run === start.run)
  deps.log('info', `the library of "${who}" now has a folder of its own: ${found?.items ?? 0} items, ${found?.collections ?? 0} playlists, ${found?.spaces ?? 0} spaces (${found?.left ?? 0} left out); the old records are kept and not used again`)
}

async function describe(deps: ConvertMembersDeps, start: Start, who: string, note: (line: Line) => Promise<void>): Promise<void> {
  const {fresh, old} = start
  const root = rootOfRecord(deps.media, fresh)!
  const scratch = path.join(deps.deviceDir, 'conversion', start.run)
  // what a stopped run wrote is thrown away: its library was never in use. Only the library's own records go, never a file of the person's.
  await fs.rm(path.join(root, '.keepfin'), {recursive: true, force: true})
  await fs.rm(scratch, {recursive: true, force: true})
  const oldFolder: KeepfinFolder = {root: deps.media, format: 2, createdAt: old.createdAt, libraryId: old.libraryId, replicaId: old.replicaId, records: old.records}
  const oldDeps: StoreLibraryDeps = {deviceDir: deps.deviceDir, ...deps.store}
  const before = await LibrarySession.open(oldFolder, old.actorId, oldDeps)
  before.keepForeign()
  try {
    const whole = await before.load()
    const spaces = ((whole.spaces ?? []) as Space[]).filter((space) => space.type === 'smart' || !space.folder || inside(root, space.folder))
    const kept = new Set(spaces.map((space) => space.id))
    for (const space of (whole.spaces ?? []) as Space[]) if (!kept.has(space.id)) deps.log('warn', `space "${space.name}" of "${who}" is not inside their folder and is left out`)
    const items = whole.items.filter((entry) => {
      if (entry.managed === false) return false
      if (kept.has(entry.space ?? '') && inside(root, entry.path)) return true
      deps.log('warn', `"${entry.title}" of "${who}" is not inside their folder and is left out`)
      return false
    })
    const left = whole.items.filter((entry) => entry.managed !== false).length - items.length
    const part: PersistedLibrary = {items, collections: whole.collections, spaces, routes: undefined}
    const counts = await write(deps, start, root, scratch, part, before, oldFolder)
    await note({step: 'described', run: start.run, ...counts, left})
  } finally {
    await before.close().catch(() => undefined)
  }
}

async function write(deps: ConvertMembersDeps, start: Start, root: string, scratch: string, part: PersistedLibrary, old: LibrarySession, oldFolder: KeepfinFolder) {
  const {fresh} = start
  const created = await openKeepfinFolder(root)
  if (!created.ok) await createKeepfinFolder(root, {libraryId: fresh.libraryId, replicaId: fresh.replicaId, now: new Date().toISOString()})
  const opened = await openKeepfinFolder(root)
  if (!opened.ok || opened.folder.libraryId !== fresh.libraryId) throw new Error(`the folder ${root} cannot take the new library`)
  const target = opened.folder
  await ensureRecordsTree(recordsDir(target))
  const storeDeps: StoreLibraryDeps = {deviceDir: deps.deviceDir, ...deps.store, profileDir: scratch}
  const session = await LibrarySession.open(target, fresh.actorId, storeDeps)
  session.keepForeign()
  const entries = new Map(part.items.map((entry) => [entry.id, entry]))
  const ids = [...entries.keys()]
  const own = new Set(ids)
  // a playlist keeps its entries for other people's items (shared spaces)
  const foreign = {has: (id: string) => !own.has(id)}
  const base = {spaces: part.spaces, routes: part.routes, foreign}
  const size = deps.batch ?? BATCH
  try {
    await session.load()
    await session.save({items: [], collections: [], ...base})
    const batches = Math.ceil(ids.length / size)
    for (let n = 0; n < batches; n++) {
      const slice = ids.slice(n * size, (n + 1) * size)
      await session.save({items: [], collections: [], ...base, touched: {ids: slice, entry: (id) => entries.get(id), all: () => []}})
      await session.idle()
      await note(deps, start, {step: 'batch', run: start.run, n: n + 1, of: batches})
    }
    await session.applyDrafts(await revisionsOf(old, ids))
    // the playlists come last: they name items that exist by now
    await session.save({items: [], collections: part.collections, ...base, touched: {ids: [], entry: () => undefined, all: () => []}})
    await session.idle()
    await copyArt(oldFolder, target, ids)
  } finally {
    await session.close()
  }
  await verify(target, fresh.actorId, storeDeps, part, ids)
  await fs.rm(scratch, {recursive: true, force: true})
  return {items: ids.length, collections: part.collections.length, spaces: (part.spaces ?? []).length}
}

/** A batch line is only for the journal's reader; the crash point is named after it. */
async function note(deps: ConvertMembersDeps, _start: Start, line: Line): Promise<void> {
  await append(deps.journalFile, line)
  await deps.fault?.(line.step)
}
