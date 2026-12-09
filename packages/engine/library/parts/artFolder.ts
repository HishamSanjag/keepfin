// Where an item's art lives: the Keepfin folder of its library (.keepfin/art), with the old device folder as a fallback.
import {isDeviceId} from '../../../shared/library.js'
import type {LibraryCore} from './core.js'

export class ArtFolder {
  constructor(private readonly core: LibraryCore) {}

  /** The art folder inside the Keepfin folder for a library item; device music and unknown items keep the device folder. */
  dirOf(id: string): string | undefined {
    const entry = this.core.entries().get(id)
    if (!entry || isDeviceId(id)) return undefined
    return this.core.options.persistence?.artDirOf?.(id, entry.space)
  }

  /** One time: art saved in the device folder moves into the Keepfin folder of its item's library. */
  async moveIn(ids: string[]) {
    for (const id of ids) {
      if (this.core.closing()) return
      if (this.core.entries().has(id)) await this.core.art().migrate(id)
    }
  }

  /** These items' art arrived in the Keepfin folder (a sync brought it): the picture shows without a restart. */
  arrived(ids: readonly string[]) {
    const known: string[] = []
    for (const id of ids) {
      this.core.options.persistence?.noteArt?.(id, true)
      const entry = this.core.entries().get(id)
      if (!entry) continue
      entry.hasArt = true
      known.push(id)
    }
    if (known.length) this.core.changed(false, known, false)
  }
}
