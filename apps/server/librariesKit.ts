// Shared set-up for the tests of a library per person: a real host on a temp folder, three callers, and readers for what is stored.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {after} from 'node:test'
import {startHost, type Host} from '../../packages/engine/host.js'
import type {PersistedLibrary} from '../../packages/engine/library/index.js'
import {openKeepfinFolder, type KeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {LibrarySession} from '../../packages/engine/store/persistence.js'
import type {PushEvent, Snapshot} from '../../packages/shared/contracts.js'
import type {LibrarySnapshot} from '../../packages/shared/library.js'
import {People} from './people/registry.js'
import {ensureMediaFolder, serverPlatform} from './platform.js'

export type Caller = {personId: string; role: 'owner' | 'person'}
export const boss: Caller = {personId: 'boss', role: 'owner'}
export const bob: Caller = {personId: 'bob', role: 'person'}
export const carol: Caller = {personId: 'carol', role: 'person'}
const roots: string[] = []
const sites: Site[] = []
// a failed test never reached its stop(): whatever is still open is closed before the folders go
after(async () => {
  for (const s of sites) await stop(s).catch(() => undefined)
  for (const root of roots) fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200})
})

/** A one-second silent 8 kHz WAV; the byte value makes each file different. */
export function wav(fill: number): Buffer {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + 8000, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(8000, 40)
  return Buffer.concat([header, Buffer.alloc(8000, fill)])
}

export type Site = {root: string; config: string; media: string; registry: string; journal: string; logs: string[]; pushes: {event: PushEvent; to?: string}[]; host?: Host; people?: People}
export const site = (): Site => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-libs-'))
  roots.push(root)
  const config = path.join(root, 'config')
  fs.mkdirSync(path.join(config, 'server'), {recursive: true})
  fs.mkdirSync(path.join(root, 'source'))
  const made: Site = {root, config, media: path.join(root, 'media'), registry: path.join(config, 'server', 'libraries.json'), journal: path.join(config, 'server', 'conversion.jsonl'), logs: [], pushes: []}
  sites.push(made)
  return made
}

export async function boot(s: Site, libraries: boolean, fault?: (point: string) => void | Promise<void>): Promise<Host> {
  await ensureMediaFolder({config: s.config, media: s.media})
  s.people = new People({dir: path.join(s.config, 'people')})
  s.host = await startHost(serverPlatform({config: s.config, media: s.media, version: '1.0.0'}), (event, to) => void s.pushes.push({event, to}), {
    primaryPersonId: () => 'boss',
    people: s.people,
    knownPerson: () => true,
    personName: (id) => id,
    log: (level, area, line) => void s.logs.push(`${level} ${area}: ${line}`),
    libraries: libraries ? {registryFile: s.registry, fault} : undefined,
  })
  return s.host
}
export const stop = async (s: Site) => {
  const {host, people} = s
  s.host = undefined
  s.people = undefined
  await host?.close()
  people?.closeAll()
}

export const state = async (s: Site, who: Caller) => (await s.host!.handle({op: 'state'}, who)) as Snapshot
export const library = async (s: Site, who: Caller) => (await s.host!.handle({op: 'libraryState'}, who)) as LibrarySnapshot
export const titles = async (s: Site, who: Caller) => (await library(s, who)).items.map((item) => item.title).sort()
export const itemOf = async (s: Site, who: Caller, title: string) => (await library(s, who)).items.find((item) => item.title === title)
export const musicOf = async (s: Site, who: Caller) => (await state(s, who)).settings.library.spaces.find((space) => space.type === 'folder' && space.kind === 'music' && !space.from)!.id
export const importBoss = async (s: Site, name = 'boss', fill = 1) => {
  const file = path.join(s.root, 'source', `${name}.wav`)
  fs.writeFileSync(file, wav(fill))
  return ((await s.host!.handle({op: 'libraryImport', paths: [file], space: 'music', importMode: 'copy'}, boss)) as {added: string[]}).added[0]
}
export const upload = async (s: Site, who: Caller, name: string, fill: number) => {
  const file = path.join(s.root, 'source', name)
  fs.writeFileSync(file, wav(fill))
  return (await s.host!.importUploaded(await musicOf(s, who), file, '', who)).added[0]
}
export const favorite = (s: Site, who: Caller, id: string, on: boolean) => s.host!.handle({op: 'libraryFavorite', ids: [id], favorite: on}, who)
export const playlistsOf = async (s: Site, who: Caller) => (await library(s, who)).collections.filter((list) => list.kind === 'own').map((list) => list.name).sort()

type Record_ = {libraryId: string; replicaId: string; actorId: string; records: string; removedAt?: string; root?: string; format?: number}
export type Registry = {libraries: Record<string, Record_>; primarySanitized?: boolean; retired?: (Record_ & {reason: string})[]}
export const registryOf = (s: Site): Registry => JSON.parse(fs.readFileSync(s.registry, 'utf8')) as Registry

/** What a library holds, read straight from its records (the host must be closed). */
export async function storedAt(s: Site, record: {libraryId: string; replicaId: string; actorId: string; records: string; root?: string}, foreign = false): Promise<PersistedLibrary> {
  // a member's library is the Keepfin folder at record.root (below the media folder); the first build's lived in the media folder's records
  const base = record.root ? path.join(s.media, ...record.root.split('/')) : s.media
  const opened = await openKeepfinFolder(base)
  assert.ok(opened.ok)
  const folder: KeepfinFolder = {root: base, format: opened.folder.format, createdAt: opened.folder.createdAt, libraryId: record.libraryId, replicaId: record.replicaId, records: record.records}
  const session = await LibrarySession.open(folder, record.actorId, {deviceDir: s.config, newId: randomUUID, now: Date.now})
  if (foreign) session.keepForeign()
  try {
    return await session.model().then((model) => ({items: model.items, collections: model.collections, spaces: model.spaces, routes: model.routes}))
  } finally {
    await session.close()
  }
}
/** oreign: playlist entries for items of other people's libraries are kept in the model. */
export const stored = async (s: Site, personId: string, foreign = false) => storedAt(s, registryOf(s).libraries[personId], foreign)
/** The item ids of a person's own playlist, as that person sees it. */
export const playlistItems = async (s: Site, who: Caller, name: string) => (await library(s, who)).collections.find((list) => list.kind === 'own' && list.name === name)?.itemIds


/** The folder's active library (folder.json), as the first owner's own. */
export async function activeLibrary(s: Site): Promise<{libraryId: string; replicaId: string; records: string; libraries?: {libraryId: string; role: string; records: string}[]}> {
  const opened = await openKeepfinFolder(s.media)
  assert.ok(opened.ok)
  return {libraryId: opened.folder.libraryId, replicaId: opened.folder.replicaId, records: opened.folder.records ?? '', libraries: opened.folder.libraries}
}

/** The text of every op segment of a library's records (ops are kept as lines of JSON): to look for ids that must not be there. */
export function opsText(s: Site, records: string): string {
  const base = path.join(s.media, '.keepfin', ...(records ? records.split('/') : []), 'ops')
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name))
      else out.push(fs.readFileSync(path.join(dir, entry.name), 'latin1'))
    }
  }
  if (fs.existsSync(base)) walk(base)
  return out.join('\n')
}
