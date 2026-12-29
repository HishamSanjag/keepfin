// What this PC keeps of the spaces other people share (SERVER-MODE-SPEC 4.3.1), in `<userData>/server-shared/`: the spaces list, one list of
// items per space, the kept files (named by their hash) and covers. Nothing here is part of the person's own library.
import fs from 'node:fs/promises'
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../store/atomic.js'

export type WireSpace = {id: string; name: string; kind: 'music' | 'video' | 'mixed'; ownerName: string; level: 'view' | 'add' | 'manage'; count: number; bytes: number}
export type WireItem = {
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
  media: 'audio' | 'video' | 'image' | 'other'
  content: string
  size: number
  addedAt: number
  hasArt: boolean
  favorite?: boolean
}

export type SharedRecord = {v: 1; libraryId: string; version?: string; spaces: WireSpace[]; kept: string[]; updatedAt?: number}
const empty = (libraryId: string): SharedRecord => ({v: 1, libraryId, spaces: [], kept: []})
const safe = (id: string) => id.replace(/[^\w-]/g, '_').slice(0, 100)
export const hexOf = (content: string) => /^sha256:([0-9a-f]{64})$/.exec(content)?.[1]

export class SharedStore {
  record: SharedRecord = empty('')
  private readonly lists = new Map<string, WireItem[]>()
  /** Hashes of the files on this PC. */
  private have = new Set<string>()
  private art = new Set<string>()

  constructor(
    readonly dir: string,
    private readonly libraryId: string,
  ) {}

  private get file() {
    return path.join(this.dir, 'state.json')
  }
  fileOf = (hex: string) => path.join(this.dir, 'files', hex)
  partOf = (hex: string) => path.join(this.dir, 'parts', `${hex}.part`)
  artOf = (itemId: string) => path.join(this.dir, 'art', safe(itemId))

  async load(): Promise<void> {
    const stored = await readJson<SharedRecord>(this.file).catch(() => undefined)
    this.record = stored?.v === 1 && stored.libraryId === this.libraryId ? {...empty(this.libraryId), ...stored} : empty(this.libraryId)
    const names = async (sub: string) => new Set(await fs.readdir(path.join(this.dir, sub)).catch(() => [] as string[]))
    this.have = await names('files')
    this.art = await names('art')
  }

  save(): Promise<void> {
    return writeJsonAtomic(this.file, this.record)
  }

  /** The items of one space as last copied; empty when there is no copy. */
  async items(spaceId: string): Promise<WireItem[]> {
    let list = this.lists.get(spaceId)
    if (!list) {
      list = (await readJson<{items: WireItem[]}>(path.join(this.dir, 'items', `${safe(spaceId)}.json`)).catch(() => undefined))?.items ?? []
      this.lists.set(spaceId, list)
    }
    return list
  }

  async setItems(spaceId: string, items: WireItem[]): Promise<void> {
    this.lists.set(spaceId, items)
    await writeJsonAtomic(path.join(this.dir, 'items', `${safe(spaceId)}.json`), {items})
  }

  async dropItems(spaceId: string): Promise<void> {
    this.lists.delete(spaceId)
    await fs.rm(path.join(this.dir, 'items', `${safe(spaceId)}.json`), {force: true}).catch(() => undefined)
  }

  hasFile = (hex: string) => this.have.has(hex)
  hasArt = (itemId: string) => this.art.has(safe(itemId))
  noteFile(hex: string) {
    this.have.add(hex)
  }
  noteArt(itemId: string) {
    this.art.add(safe(itemId))
  }

  /** Removes every kept file and cover that [wanted] (hashes) and [wantedArt] (item ids) no longer name. */
  async prune(wanted: ReadonlySet<string>, wantedArt: ReadonlySet<string>): Promise<void> {
    for (const hex of [...this.have]) {
      if (wanted.has(hex)) continue
      await fs.rm(this.fileOf(hex), {force: true}).catch(() => undefined)
      this.have.delete(hex)
    }
    const keepArt = new Set([...wantedArt].map(safe))
    for (const name of [...this.art]) {
      if (keepArt.has(name)) continue
      await fs.rm(path.join(this.dir, 'art', name), {force: true}).catch(() => undefined)
      this.art.delete(name)
    }
  }

  /** Bytes of the files on this PC (each file once). */
  async usedBytes(): Promise<number> {
    let total = 0
    for (const hex of this.have) total += (await fs.stat(this.fileOf(hex)).then((s) => s.size, () => 0))
    return total
  }

  /** Everything is removed: the sign-in ended or the person left the server. With rememberKept only the choice of kept spaces stays. */
  async clear(rememberKept: boolean): Promise<void> {
    const {kept} = this.record
    this.lists.clear()
    this.have.clear()
    this.art.clear()
    this.record = empty(this.libraryId)
    await fs.rm(this.dir, {recursive: true, force: true}).catch(() => undefined)
    if (!rememberKept || !kept.length) return
    this.record.kept = kept
    await this.save()
  }
}
