// What this PC keeps of the server's files, saved per device in `<deviceDir>/server-keep.json` (it belongs to the library it was made for).
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import type {AlwaysKind} from '../../shared/serverMode.js'

export const GB = 1024 ** 3
/** "Keep everything" while this much stays free beyond what the library still needs. */
export const EVERYTHING_MARGIN = 50 * GB
/** The automatic part's share of the free space when the person did not pick a size. */
export const AUTO_SHARE = 0.2
export const AUTO_SINCE_DAYS = 30

export interface KeepChoice {
  mode?: 'everything' | 'auto'
  capBytes?: number
}

export interface KeepSettings {
  choice: KeepChoice
  always: {spaces: string[]; playlists: string[]; items: string[]}
  /** Items this PC made or downloaded itself: first in the automatic part. */
  downloadedHere: string[]
  /** Items this PC let go on purpose (Remove from this PC): the files step never brings them back. */
  letGo: string[]
  /** Items the person got here on purpose (Get it on this PC): making room never takes them, only Remove and Free up do. */
  got: string[]
}

type Stored = KeepSettings & {v: 1; libraryId: string}
export const emptyKeep = (): KeepSettings => ({choice: {}, always: {spaces: [], playlists: [], items: []}, downloadedHere: [], letGo: [], got: []})
const LISTS = {space: 'spaces', playlist: 'playlists', item: 'items'} as const

export class KeepStore {
  private cache: KeepSettings | undefined
  private readonly file: string

  constructor(dir: string, private readonly libraryId: string) {
    this.file = path.join(dir, 'server-keep.json')
  }

  async read(): Promise<KeepSettings> {
    if (this.cache) return this.cache
    const stored = await readJson<Stored>(this.file).catch(() => undefined)
    this.cache = stored?.v === 1 && stored.libraryId === this.libraryId ? {...emptyKeep(), ...stored, always: {...emptyKeep().always, ...stored.always}} : emptyKeep()
    return this.cache
  }

  private async save(next: KeepSettings): Promise<void> {
    this.cache = next
    await writeJsonAtomic(this.file, {v: 1, libraryId: this.libraryId, ...next} satisfies Stored)
  }

  async setChoice(choice: KeepChoice): Promise<void> {
    await this.save({...(await this.read()), choice})
  }

  async setAlways(kind: AlwaysKind, id: string, on: boolean): Promise<void> {
    const now = await this.read()
    const list = now.always[LISTS[kind]].filter((x) => x !== id)
    await this.save({...now, always: {...now.always, [LISTS[kind]]: on ? [...list, id] : list}})
  }

  /** Marks items as let go on this PC (or, with on false, as wanted here again). */
  async setLetGo(ids: readonly string[], on: boolean): Promise<void> {
    const now = await this.read()
    const rest = now.letGo.filter((id) => !ids.includes(id))
    const next = on ? [...rest, ...ids] : rest
    const got = on ? now.got.filter((id) => !ids.includes(id)) : now.got
    if (got.length !== now.got.length || next.length !== now.letGo.length || next.some((id, i) => id !== now.letGo[i])) await this.save({...now, letGo: next, got})
  }

  /** Get it on this PC: wanted here again, and safe from making room. */
  async noteGot(id: string): Promise<void> {
    await this.setLetGo([id], false)
    const now = await this.read()
    if (!now.got.includes(id)) await this.save({...now, got: [...now.got, id]})
  }

  async noteDownloadedHere(ids: string[]): Promise<void> {
    const now = await this.read()
    const fresh = ids.filter((id) => !now.downloadedHere.includes(id))
    if (fresh.length) await this.save({...now, downloadedHere: [...now.downloadedHere, ...fresh]})
  }
}

/** The mode and the automatic size that apply now. [free]: free bytes on the disk; [missing]: bytes of the library's files not on this PC yet. */
export function resolveKeep(choice: KeepChoice, free: number, missing: number): {mode: 'everything' | 'auto'; capBytes: number; chosen: boolean} {
  const chosen = choice.mode !== undefined
  const mode = choice.mode ?? (free - missing >= EVERYTHING_MARGIN ? 'everything' : 'auto')
  if (mode === 'everything') return {mode, capBytes: 0, chosen}
  return {mode, capBytes: choice.capBytes !== undefined && choice.capBytes > 0 ? Math.trunc(choice.capBytes) : Math.floor(free * AUTO_SHARE), chosen}
}
