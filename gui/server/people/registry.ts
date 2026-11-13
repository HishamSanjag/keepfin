// Opens each person's own stores on demand and keeps a bounded number of them open.
import {existsSync, mkdirSync, readdirSync, rmSync} from 'node:fs'
import path from 'node:path'
import {PersonPrefs} from './prefs.js'
import {PersonState} from './state.js'

export const MAX_OPEN_PEOPLE = 64

export type PersonStores = {state: PersonState; prefs: PersonPrefs}

/** Person ids become folder names, so only plain characters pass. */
export const isPersonId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)

export class People {
  /** Insertion order is recency: the first entry is the least recently used. */
  private readonly open = new Map<string, PersonStores>()

  constructor(private readonly options: {dir: string; limit?: number}) {}

  forPerson(personId: string): PersonStores {
    this.check(personId)
    const known = this.open.get(personId)
    if (known) {
      this.open.delete(personId)
      this.open.set(personId, known)
      return known
    }
    const dir = this.folder(personId)
    mkdirSync(dir, {recursive: true})
    const stores = {state: new PersonState(dir), prefs: new PersonPrefs(dir)}
    stores.state.load()
    stores.prefs.load()
    this.open.set(personId, stores)
    const limit = this.options.limit ?? MAX_OPEN_PEOPLE
    while (this.open.size > limit) this.evict(this.open.keys().next().value as string)
    return stores
  }

  /** Closes a person's stores and deletes everything kept for them. */
  remove(personId: string) {
    this.check(personId)
    this.evict(personId)
    rmSync(this.folder(personId), {recursive: true, force: true})
  }

  closeAll() {
    for (const id of [...this.open.keys()]) this.evict(id)
  }

  private evict(personId: string) {
    const stores = this.open.get(personId)
    this.open.delete(personId)
    stores?.state.close()
    stores?.prefs.close()
  }

  /** Where the person's files live (their activity and followed artists are kept there by the host). */
  folder(personId: string) {
    this.check(personId)
    return path.join(this.options.dir, personId)
  }

  /** Everyone with a followed-artists file, opened or not. */
  followers(): string[] {
    try {
      return readdirSync(this.options.dir, {withFileTypes: true})
        .filter((entry) => entry.isDirectory() && isPersonId(entry.name) && existsSync(path.join(this.options.dir, entry.name, 'following.json')))
        .map((entry) => entry.name)
    } catch {
      return []
    }
  }

  private check(personId: string) {
    if (!isPersonId(personId)) throw new Error('That person is not valid.')
  }
}
