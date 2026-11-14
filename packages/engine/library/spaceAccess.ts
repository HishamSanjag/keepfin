// Who sees each space on a server. A small server-wide file beside the library, never part of the synced space.
import fs from 'node:fs'
import path from 'node:path'
import {isDefaultAccess, parseAccess, type SpaceAccess} from '../../shared/visibility.js'

export class SpaceAccessStore {
  private readonly map = new Map<string, SpaceAccess>()

  constructor(private readonly file: string) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as {spaces?: Record<string, unknown>}
      for (const [id, raw] of Object.entries(saved.spaces ?? {})) {
        try {
          const access = parseAccess(raw)
          if (!isDefaultAccess(access)) this.map.set(id, access)
        } catch {
          // an unreadable entry stays private
        }
      }
    } catch {
      // no file yet
    }
  }

  /** The space's access, or undefined for the default (owners only). */
  get(spaceId: string): SpaceAccess | undefined {
    return this.map.get(spaceId)
  }

  /** True when any space is shared (so the desktop, which never shares, does no work). */
  get any(): boolean {
    return this.map.size > 0
  }

  set(spaceId: string, access: SpaceAccess) {
    if (isDefaultAccess(access)) this.map.delete(spaceId)
    else this.map.set(spaceId, access)
    this.save()
  }

  forget(spaceId: string) {
    if (this.map.delete(spaceId)) this.save()
  }

  private save() {
    fs.mkdirSync(path.dirname(this.file), {recursive: true})
    const temp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify({version: 1, spaces: Object.fromEntries(this.map)}))
    fs.renameSync(temp, this.file)
  }
}
