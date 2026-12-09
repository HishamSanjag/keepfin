// Durable cover art and video posters, one file per item in <userData>/library-art.
// Kept apart from the temporary inspection thumbnails, which are evictable.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {run} from '../engine/process.js'

const extensions = ['jpg', 'png', 'webp'] as const
const mimeToExt: Record<string, (typeof extensions)[number]> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
export const artTypes: Record<string, string> = {jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp'}
export const MAX_ART_BYTES = 8_000_000

/** Sniffs the real image type; embedded pictures mislabel their mime often enough. */
export function sniffImage(bytes: Uint8Array): (typeof extensions)[number] | undefined {
  if (bytes.length > 12) {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg'
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'webp'
  }
}

/** A picture cut from a video frame is a stand-in: it is saved as `<id>.frame.<ext>` and any real picture wins over it. */
export const isFrameArt = (name: string) => /\.frame\.(jpg|png|webp)$/.test(name)

/** The item id a picture file belongs to (`<id>.jpg` and `<id>.frame.jpg` both name `<id>`). */
export const artIdOf = (name: string) => name.replace(/\.(jpg|png|webp)(\.tmp)?$/, '').replace(/\.frame$/, '')

/** Removes an item's stand-in pictures from a folder. */
export async function removeFrameArt(directory: string, id: string) {
  await Promise.all(extensions.map((ext) => fs.rm(path.join(directory, `${id}.frame.${ext}`), {force: true})))
}

export class ArtStore {
  constructor(readonly directory: string) {}

  private file(id: string, ext: string, frame = false) {
    return path.join(this.directory, `${id}${frame ? '.frame' : ''}.${ext}`)
  }

  /** Ids of the items that have stored art. */
  async ids(): Promise<string[]> {
    const names = await fs.readdir(this.directory).catch(() => [] as string[])
    return [...new Set(names.filter((name) => /\.(jpg|png|webp)$/.test(name)).map(artIdOf))]
  }

  /** Path of the real picture, or of the stand-in frame when there is no real one. */
  async find(id: string): Promise<string | undefined> {
    return (await this.findKind(id, false)) ?? this.findKind(id, true)
  }

  /** Path of one kind of picture: the real one or the video-frame stand-in. */
  async findKind(id: string, frame: boolean): Promise<string | undefined> {
    for (const ext of extensions) {
      const candidate = this.file(id, ext, frame)
      if ((await fs.stat(candidate).catch(() => undefined))?.isFile()) return candidate
    }
  }

  /** Stores image bytes atomically; returns false when they are not a supported image. A frame never replaces a real picture, and a real one removes the frame. */
  async put(id: string, bytes: Uint8Array, mime?: string, frame = false): Promise<boolean> {
    if (!bytes.length || bytes.length > MAX_ART_BYTES) return false
    const ext = sniffImage(bytes) ?? (mime ? mimeToExt[mime.toLowerCase()] : undefined)
    if (!ext) return false
    if (frame && (await this.findKind(id, false))) return true
    await fs.mkdir(this.directory, {recursive: true})
    const target = this.file(id, ext, frame)
    const temporary = `${target}.tmp`
    try {
      await fs.writeFile(temporary, bytes)
      await Promise.all(extensions.map((other) => fs.rm(this.file(id, other, frame), {force: true})))
      if (!frame) await removeFrameArt(this.directory, id)
      await fs.rename(temporary, target)
    } finally {
      await fs.rm(temporary, {force: true})
    }
    return true
  }

  async remove(id: string) {
    await Promise.all(extensions.flatMap((ext) => [fs.rm(this.file(id, ext), {force: true}), fs.rm(this.file(id, ext, true), {force: true})]))
  }

  /** Re-keys art when an item's path (and so its id) changes. */
  async rename(from: string, to: string) {
    const real = await this.findKind(from, false)
    const stand = await this.findKind(from, true)
    if (!real && !stand) return
    await this.remove(to)
    for (const [existing, frame] of [[real, false], [stand, true]] as const) {
      if (existing) await fs.rename(existing, this.file(to, path.extname(existing).slice(1), frame)).catch(() => {})
    }
  }

  /** Deletes art files whose item is gone. */
  async prune(keep: Set<string>) {
    for (const name of await fs.readdir(this.directory).catch(() => [] as string[])) {
      if (!keep.has(artIdOf(name))) await fs.rm(path.join(this.directory, name), {force: true})
    }
  }
}

/** An item's art lives in its library's Keepfin folder (.keepfin/art); the old device folder is only read, and emptied by migrate(). */
export class LibraryArt {
  constructor(
    private readonly legacy: ArtStore,
    private readonly folderDir: (id: string) => string | undefined,
  ) {}

  private folder(id: string) {
    const dir = this.folderDir(id)
    return dir ? new ArtStore(dir) : undefined
  }

  /** True when the item's Keepfin art folder is the legacy folder itself (nothing to move or clean). */
  private same(id: string) {
    const dir = this.folderDir(id)
    return !!dir && path.resolve(dir) === path.resolve(this.legacy.directory)
  }

  /** The legacy folder's ids (art saved before pictures moved into the Keepfin folder). */
  ids() {
    return this.legacy.ids()
  }

  /** A real picture in either folder wins over any stand-in frame. */
  async find(id: string): Promise<string | undefined> {
    const folder = this.folder(id)
    return (
      (await folder?.findKind(id, false)) ??
      (await this.legacy.findKind(id, false)) ??
      (await folder?.findKind(id, true)) ??
      this.legacy.findKind(id, true)
    )
  }

  /** [frame]: the picture is cut from a video frame (a stand-in a real picture replaces). */
  async put(id: string, bytes: Uint8Array, mime?: string, frame = false): Promise<boolean> {
    const folder = this.folder(id)
    if (!folder) return this.legacy.put(id, bytes, mime, frame)
    if (frame && (await this.legacy.findKind(id, false))) return true
    if (!(await folder.put(id, bytes, mime, frame))) return false
    if (!this.same(id)) {
      const old = frame ? await this.legacy.findKind(id, true) : undefined
      if (old) await fs.rm(old, {force: true})
      else if (!frame) await this.legacy.remove(id)
    }
    return true
  }

  async remove(id: string) {
    await Promise.all([this.folder(id)?.remove(id), this.same(id) ? undefined : this.legacy.remove(id)])
  }

  async rename(from: string, to: string) {
    await this.folder(from)?.rename(from, to)
    if (!this.same(from)) await this.legacy.rename(from, to)
  }

  /** Moves an item's art from the legacy folder into its Keepfin folder: copied and size-checked first, never lost. True when it moved or was already there. */
  async migrate(id: string): Promise<boolean> {
    const folder = this.folder(id)
    const old = await this.legacy.find(id)
    if (!folder || !old || this.same(id)) return false
    const stand = isFrameArt(old)
    if (await (stand ? folder.find(id) : folder.findKind(id, false))) {
      await this.legacy.remove(id)
      return true
    }
    const dir = this.folderDir(id)!
    const target = path.join(dir, path.basename(old))
    const temporary = `${target}.tmp`
    try {
      await fs.mkdir(dir, {recursive: true})
      await fs.copyFile(old, temporary)
      if ((await fs.stat(temporary)).size !== (await fs.stat(old)).size) return false
      await fs.rename(temporary, target)
      if (!stand) await removeFrameArt(dir, id)
    } catch {
      return false
    } finally {
      await fs.rm(temporary, {force: true})
    }
    await fs.rm(old, {force: true})
    return true
  }
}

/** A poster frame at `fraction` of the duration (10% by default), at most 640 px wide. Falls back to the first frame. */
export async function posterFrame(
  ffmpeg: string,
  file: string,
  duration: number | undefined,
  fraction = 0.1,
): Promise<Buffer | undefined> {
  const seek = duration && duration > 1 ? Math.max(0, duration * fraction) : 0
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-poster-'))
  const target = path.join(directory, 'frame.jpg')
  try {
    for (const position of seek > 0 ? [seek, 0] : [0]) {
      const result = await run(
        ffmpeg,
        [
          '-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1', '-protocol_whitelist', 'file',
          '-ss', position.toFixed(2), '-i', file, '-map', '0:v:0', '-frames:v', '1',
          '-vf', 'scale=w=min(640\\,iw):h=-2', '-q:v', '4', '-y', target,
        ],
        {timeoutMs: 30_000, lowPriority: true},
      ).catch(() => undefined)
      if (result?.code === 0) {
        const bytes = await fs.readFile(target).catch(() => undefined)
        if (bytes?.length) return bytes
      }
    }
  } finally {
    await fs.rm(directory, {recursive: true, force: true})
  }
}
