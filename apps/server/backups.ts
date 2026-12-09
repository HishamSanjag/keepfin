import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {SqlState} from '../../packages/engine/sqlstate/sqlstate.js'
import {desiredEntries, deletedItems, DEFAULT_OPTIONS} from '../../packages/engine/sqlstate/desired.js'
import {decodeSegment} from '../../packages/shared/core/sync.js'
import {listSegments} from '../../packages/engine/net/segments.js'
import type {PersonSyncSource} from '../../packages/engine/library/personSync.js'
import {prepareCopyFolder} from '../../packages/engine/copiesHost.js'
import {copyMetadata} from '../../packages/engine/copies/placeRun.js'
import {readBaseline} from '../../packages/engine/copies/baseline.js'
import {runCopy} from '../../packages/engine/copies/run.js'
import {writeRelationship} from '../../packages/engine/copies/generation.js'
import {purgeTrash, pruneVersions} from '../../packages/engine/copies/versions.js'
import {readJson, writeJsonAtomic} from '../../packages/engine/store/atomic.js'
import {openKeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {formatBytes, type Logger} from './log.js'
import type {Accounts} from './accounts.js'

export type Backup = {
  id: string
  person: string
  path: string
  mode: 'backup' | 'mirror'
  everyHours: number
  createdAt: number
  lastRun?: number
  files: number
  bytes: number
  copied: number
  problem?: string
  held?: boolean
  changes?: number
  heldPerson?: string
}
/** A backup as a person's devices see it: [problem] when its last run failed. */
export type CoveringBackup = {id: string; mode: 'backup' | 'mirror'; lastRun?: number; problem?: true; running?: true; files?: number}
type Options = {dataDir: string; mediaRoot?: string; source?: PersonSyncSource; accounts: Accounts; log: Logger}
const within = (child: string, parent: string) => {
  const relative = path.relative(parent, child)
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
}

export class Backups {
  private rows: Backup[] = []
  private readonly ready: Promise<void>
  private active?: Promise<Backup>
  private running?: string
  private timer?: NodeJS.Timeout
  private closed = false
  private edits: Promise<unknown> = Promise.resolve()
  private readonly file: string

  constructor(private readonly options: Options) {
    this.file = path.join(options.dataDir, 'copies.json')
    this.ready = readJson<{version: number; backups: Backup[]}>(this.file).then(saved => {
      if (saved && (saved.version !== 1 || !Array.isArray(saved.backups))) throw new Error('The saved backups could not be read.')
      this.rows = saved?.backups ?? []
    })
    this.ready.catch(error => options.log.error('server', `backups: ${String(error)}`))
    this.timer = setInterval(() => void this.tick().catch(error => options.log.error('server', `backups: ${String(error)}`)), 60000)
    this.timer.unref()
  }

  private async tick() {
    await this.ready
    if (this.closed || this.active) return
    const due = this.rows.find(row => Date.now() - (row.lastRun ?? row.createdAt) >= row.everyHours * 3600000)
    if (due) await this.run(due.id)
  }

  async list() {
    await this.ready
    this.options.log.info('server', 'backups: looked at the backups')
    return this.rows.map(row => ({...row, running: row.id === this.running}))
  }

  /** The backups that hold a person's library, for the Where list of their devices: no folders, and no log line (devices ask on every pass). */
  async covering(person: string): Promise<CoveringBackup[]> {
    await this.ready
    return this.rows
      .filter(row => row.person === person || row.person === 'everyone')
      // the files it holds are told only for the person's own backup: Everyone's counts every person's files
      .map(row => ({id: row.id, mode: row.mode, ...(row.lastRun ? {lastRun: row.lastRun} : {}), ...(row.problem ? {problem: true} : {}), ...(row.id === this.running ? {running: true} : {}), ...(row.person === person && row.lastRun ? {files: row.files} : {})}))
  }

  private edit<T>(work: () => Promise<T>): Promise<T> {
    const result = this.edits.then(async () => { await this.ready; return work() })
    this.edits = result.catch(() => undefined)
    return result
  }

  private save() { return writeJsonAtomic(this.file, {version: 1, backups: this.rows}) }

  private async folder(input: string): Promise<string> {
    if (!path.isAbsolute(input)) throw new Error('Enter an absolute folder path on the server.')
    if ((await fs.lstat(input)).isSymbolicLink()) throw new Error('Choose the backup folder directly, rather than a link.')
    const folder = await fs.realpath(input)
    if (!(await fs.stat(folder)).isDirectory()) throw new Error('Choose a folder on the server.')
    const protectedFolders = [path.dirname(this.options.dataDir), this.options.mediaRoot].filter((value): value is string => !!value)
    if (!this.options.mediaRoot && this.options.source) {
      for (const person of this.options.accounts.list()) {
        const mine = await this.options.source.libraryFor(person.id)
        if (mine) protectedFolders.push(mine.lib.root)
      }
    }
    for (const base of protectedFolders) {
      const real = await fs.realpath(base)
      if (within(folder, real) || within(real, folder)) throw new Error('The backup folder must be separate from the media and data folders.')
    }
    const probe = path.join(folder, `.keepfin-write-${randomUUID()}`)
    const handle = await fs.open(probe, 'wx')
    try { await handle.writeFile('') } finally { await handle.close(); await fs.unlink(probe) }
    return folder
  }

  add(input: Record<string, unknown>): Promise<Backup> {
    return this.edit(async () => {
      if (this.closed) throw new Error('The server is stopping.')
      if (!this.options.source) throw new Error('Libraries are not available on this server.')
      if (input.mode !== 'backup' && input.mode !== 'mirror') throw new Error('Choose Backup or Mirror.')
      if (typeof input.person !== 'string' || (input.person !== 'everyone' && !this.options.accounts.get(input.person))) throw new Error('Choose whose library to back up.')
      if (typeof input.path !== 'string') throw new Error('Enter a folder on the server.')
      const folder = await this.folder(input.path)
      if (this.rows.some(row => within(folder, row.path) || within(row.path, folder))) throw new Error('That folder is already used by a backup.')
      const hours = input.everyHours ?? 24
      if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 8760) throw new Error('Choose a schedule from 1 to 8760 hours.')
      const row: Backup = {id: randomUUID(), person: input.person, path: folder, mode: input.mode, everyHours: hours, createdAt: Date.now(), files: 0, bytes: 0, copied: 0}
      this.rows.push(row)
      try { await this.save() } catch (error) { this.rows.pop(); throw error }
      this.options.log.info('server', `backups: added a ${row.mode} to ${folder}`)
      return {...row}
    })
  }

  remove(id: string): Promise<void> {
    return this.edit(async () => {
      if (this.running === id) throw new Error('Wait for this backup to finish before removing it.')
      const row = this.rows.find(row => row.id === id)
      if (!row) throw new Error('That backup no longer exists.')
      const previous = this.rows
      this.rows = this.rows.filter(row => row.id !== id)
      try { await this.save() } catch (error) { this.rows = previous; throw error }
      this.options.log.info('server', `backups: removed the backup to ${row.path}; its files were kept`)
    })
  }

  run(id: string, confirmHeld = false): Promise<Backup> {
    if (this.closed) return Promise.reject(new Error('The server is stopping.'))
    if (this.active) return Promise.reject(new Error('A backup is already running.'))
    this.running = id
    const work = this.perform(id, confirmHeld).finally(() => { this.running = undefined; this.active = undefined })
    this.active = work
    return work
  }

  private async perform(id: string, confirmHeld: boolean): Promise<Backup> {
    await this.ready
    await this.edits
    const row = this.rows.find(row => row.id === id)
    if (!row) throw new Error('That backup no longer exists.')
    try {
      if (await this.folder(row.path) !== row.path) throw new Error('The backup folder has moved; add it again at its current path.')
      const people = row.person === 'everyone' ? this.options.accounts.list() : [this.options.accounts.get(row.person)].filter(person => !!person)
      if (!people.length) throw new Error('The person this backup belongs to no longer exists.')
      let files = 0, bytes = 0, copied = 0
      for (const person of people) {
        this.options.log.info('server', `backups: started the backup of ${person.name}'s library to ${row.path}`)
        const result = await this.copyPerson(row, person.id, confirmHeld && row.heldPerson === person.id)
        files += result.files; bytes += result.bytes; copied += result.copied
      }
      Object.assign(row, {lastRun: Date.now(), files, bytes, copied, problem: undefined, held: false, changes: 0, heldPerson: undefined})
      this.options.log.info('server', `backups: finished (${files.toLocaleString('en-US')} files, ${formatBytes(bytes)}, ${copied} new)`)
      await this.save()
      return {...row}
    } catch (error) {
      row.lastRun = Date.now()
      row.problem = error instanceof Error ? error.message : String(error)
      this.options.log.error('server', `backups: ${row.problem}`)
      await this.save()
      throw error
    }
  }

  private async copyPerson(row: Backup, personId: string, confirmHeld: boolean) {
    const mine = await this.options.source?.libraryFor(personId)
    if (!mine) throw new Error('This person has no library on the server yet.')
    const lib = mine.lib
    const release = await lib.hold?.()
    const stateDir = path.join(this.options.dataDir, 'copies', row.id, personId)
    await fs.mkdir(stateDir, {recursive: true})
    const db = new SqlState(':memory:')
    try {
      await lib.flush()
      for (const segment of await listSegments(lib.root, lib.records)) {
        const decoded = decodeSegment(await fs.readFile(segment.file), mine.libraryId)
        if (!decoded.ok) throw new Error('The library records could not be read; the backup was left alone.')
        db.admit(decoded.ops, decoded.signer)
      }
      if (db.rebuildRequired) throw new Error('The library needs review before it can be backed up.')
      const opened = await openKeepfinFolder(lib.root)
      if (!opened.ok || opened.folder.libraryId !== mine.libraryId) throw new Error('The library folder could not be opened.')
      const copyRoot = row.person === 'everyone' ? path.join(row.path, personId) : row.path
      if (row.person === 'everyone') await fs.mkdir(copyRoot, {recursive: true})
      const realCopy = await fs.realpath(copyRoot)
      if (!within(realCopy, row.path)) throw new Error('A backup folder points outside its chosen drive.')
      const prepared = await prepareCopyFolder(copyRoot, mine.libraryId, randomUUID, new Date().toISOString())
      if (prepared.created) await writeRelationship(stateDir, {generation: 0, previewConfirmed: true})
      const entries = [...desiredEntries(db.db, opened.folder.replicaId, {all: true, spaces: [], playlists: [], smart: [], favourites: false}, true, true, undefined, {nowMs: Date.now(), anyPlacement: true})]
      const report = await runCopy({mainRoot: lib.root, copyRoot, stateDir, placeId: row.id, mode: row.mode, device: 'Keepfin Server', desired: entries, deleted: deletedItems(db.db), previewConfirmed: true, deleteGuardPercent: 10, confirmHeld})
      if (report.held) { row.heldPerson = personId; row.held = true; row.changes = report.summary?.destructive ?? 0 }
      if (report.status !== 'done' || report.exec?.failedCount || report.exec?.skippedCount || report.review.some(item => item.kind !== 'KeptOnBackup')) throw new Error(report.holdReason ?? report.reason ?? report.exec?.failed[0]?.reason ?? 'Some files need review; the backup files were kept.')
      if (row.mode === 'mirror') await purgeTrash(copyRoot, Date.now())
      else await pruneVersions(copyRoot, Date.now(), DEFAULT_OPTIONS.versionsKeepDays)
      await copyMetadata(lib.root, copyRoot)
      let bytes = 0
      for (const entry of readBaseline(stateDir)) bytes += entry.copy.size
      return {files: report.manifest?.files ?? 0, bytes, copied: report.summary?.counts.CopyTo ?? 0}
    } finally { db.close(); release?.() }
  }

  async close() {
    this.closed = true
    if (this.timer) clearInterval(this.timer)
    await this.active?.catch(() => undefined)
    await this.edits
  }
}
