// Profile photos: one small image per person in `<dir>/<personId>.<ext>`.
import {mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

export const MAX_PHOTO_BYTES = 512 * 1024
const EXTENSIONS: Record<string, string> = {'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png'}
const TYPES: Record<string, string> = {webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png'}
const SAFE_ID = /^[\w-]{1,64}$/

export type Photo = {bytes: Buffer; type: string; etag: string; version: number}

export class Photos {
  constructor(private readonly dir: string) {}

  static allows = (type: string) => type in EXTENSIONS

  private find(personId: string): {file: string; ext: string} | undefined {
    if (!SAFE_ID.test(personId)) return undefined
    try {
      const name = readdirSync(this.dir).find((f) => f.startsWith(personId + '.') && path.extname(f).slice(1) in TYPES)
      return name ? {file: path.join(this.dir, name), ext: path.extname(name).slice(1)} : undefined
    } catch {
      return undefined
    }
  }

  put(personId: string, type: string, bytes: Buffer): void {
    this.remove(personId)
    mkdirSync(this.dir, {recursive: true})
    writeFileSync(path.join(this.dir, `${personId}.${EXTENSIONS[type]}`), bytes)
  }

  remove(personId: string): boolean {
    let found = false
    for (let at = this.find(personId); at; at = this.find(personId)) {
      rmSync(at.file, {force: true})
      found = true
    }
    return found
  }

  /** The photo file's modified time in ms, the page's cache-buster. */
  version(personId: string): number | undefined {
    const at = this.find(personId)
    return at ? Math.floor(statSync(at.file).mtimeMs) : undefined
  }

  read(personId: string): Photo | undefined {
    const at = this.find(personId)
    if (!at) return undefined
    const bytes = readFileSync(at.file)
    return {bytes, type: TYPES[at.ext], etag: `"${createHash('sha1').update(bytes).digest('hex')}"`, version: Math.floor(statSync(at.file).mtimeMs)}
  }
}
