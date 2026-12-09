// Who owns each space on a server and who else gets in. A small server-wide file beside the library, never part of the synced space.
// A space with no record belongs to the primary person and is shared with nobody.
import fs from 'node:fs'
import path from 'node:path'
import type {LibraryRoutes} from '../../shared/library.js'
import {isDefaultAccess, isLevel, migrateAccess, tidyAccess, type SpaceAccess} from '../../shared/visibility.js'

type Entry = {owner?: string; access?: SpaceAccess}
type Routes = LibraryRoutes
type PersonRecord = {routes?: Routes}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

function readRoutes(raw: Record<string, unknown>): Routes {
  return {music: raw.music as string, other: raw.other as string, ...(typeof raw.video === 'string' ? {video: raw.video} : {}), ...(typeof raw.photo === 'string' ? {photo: raw.photo} : {})}
}

/** One saved space entry, from today's file or from the first version (a bare access value). */
function readEntry(raw: unknown): Entry | undefined {
  if (!isRecord(raw)) return migrateAccess(raw) && {access: migrateAccess(raw)}
  const isV2 = 'owner' in raw || 'access' in raw
  if (!isV2) {
    const access = migrateAccess(raw)
    return access && {access}
  }
  const entry: Entry = {}
  if (typeof raw.owner === 'string' && raw.owner) entry.owner = raw.owner
  const access = isRecord(raw.access) ? readAccess(raw.access) : undefined
  if (access) entry.access = access
  return entry.owner || entry.access ? entry : undefined
}

function readAccess(raw: Record<string, unknown>): SpaceAccess | undefined {
  const access: SpaceAccess = {}
  if (isLevel(raw.everyone)) access.everyone = raw.everyone
  if (isRecord(raw.people)) {
    const people = Object.entries(raw.people).filter(([id, level]) => !!id && isLevel(level))
    if (people.length) access.people = Object.fromEntries(people) as SpaceAccess['people']
  }
  return tidyAccess(access)
}

export class SpaceAccessStore {
  private readonly spaces = new Map<string, Entry>()
  private readonly persons = new Map<string, PersonRecord>()

  constructor(
    private readonly file: string,
    private readonly primary: () => string = () => 'local',
  ) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as {spaces?: Record<string, unknown>; people?: Record<string, unknown>}
      for (const [id, raw] of Object.entries(saved.spaces ?? {})) {
        const entry = readEntry(raw)
        if (entry) this.spaces.set(id, entry)
      }
      for (const [id, raw] of Object.entries(saved.people ?? {})) {
        const routes = isRecord(raw) && isRecord(raw.routes) && typeof raw.routes.music === 'string' && typeof raw.routes.other === 'string' ? readRoutes(raw.routes) : undefined
        this.persons.set(id, routes ? {routes} : {})
      }
    } catch {
      // no file yet
    }
  }

  /** The person a space belongs to: its recorded owner, else the primary person. */
  ownerOf(spaceId: string): string {
    return this.spaces.get(spaceId)?.owner ?? this.primary()
  }

  /** Who else gets into the space, or undefined when nobody does. */
  accessOf(spaceId: string): SpaceAccess | undefined {
    return this.spaces.get(spaceId)?.access
  }

  /** True when the space has a recorded owner (the primary person only when a space was handed back to them): else the library that holds it decides. */
  hasOwner(spaceId: string): boolean {
    return this.spaces.get(spaceId)?.owner !== undefined
  }

  /** True when any space has a record that matters (an owner other than the primary person, or sharing). */
  get any(): boolean {
    return [...this.spaces.values()].some((entry) => entry.access || (entry.owner && entry.owner !== this.primary()))
  }

  /** True when any space belongs to someone other than the primary person (so a library with one person does no filtering). */
  get hasForeign(): boolean {
    return [...this.spaces.values()].some((entry) => entry.owner && entry.owner !== this.primary())
  }

  /** The ids of the spaces a person owns (only those with a record: the primary person owns the rest). */
  ownedBy(personId: string): string[] {
    return [...this.spaces].filter(([, entry]) => entry.owner === personId).map(([id]) => id)
  }

  /** Everyone but the primary person who owns a space or was welcomed (each of them keeps a library of their own). */
  owners(): string[] {
    const owners = [...this.spaces.values()].flatMap((entry) => (entry.owner ? [entry.owner] : []))
    return [...new Set([...owners, ...this.persons.keys()])].filter((id) => id !== this.primary())
  }

  /** Records who owns a new space (nothing is written for the primary person). */
  adopt(spaceId: string, owner: string) {
    this.update(spaceId, (entry) => (owner === this.primary() ? {...entry, owner: undefined} : {...entry, owner}))
  }

  setAccess(spaceId: string, access: SpaceAccess | undefined) {
    this.update(spaceId, (entry) => ({...entry, access: isDefaultAccess(access) ? undefined : tidyAccess(access)}))
  }

  /** Gives every space of [from] to [to], shared with nobody; returns their ids. */
  transfer(from: string, to: string): string[] {
    const moved = this.ownedBy(from)
    // handed to the primary person it is recorded, so the library that still holds it knows to give it up
    for (const id of moved) this.update(id, () => ({owner: to}))
    return moved
  }

  /** Drops the record of a space that is gone for good. */
  forget(spaceId: string) {
    if (this.spaces.delete(spaceId)) this.save()
  }

  /** Whether the person's own spaces were already made. */
  welcomed(personId: string): boolean {
    return this.persons.has(personId)
  }

  routesOf(personId: string): Routes | undefined {
    return this.persons.get(personId)?.routes
  }

  /** Records that the person's default spaces exist, and which two take their downloads. */
  markWelcomed(personId: string, routes: Routes) {
    this.persons.set(personId, {routes})
    this.save()
  }

  setRoutes(personId: string, routes: Routes) {
    this.persons.set(personId, {routes})
    this.save()
  }

  /** A removed person: their spaces' records and their own record go. */
  release(personId: string) {
    for (const id of this.ownedBy(personId)) this.spaces.delete(id)
    this.persons.delete(personId)
    // what was shared with them is shared with nobody now
    for (const [id, entry] of this.spaces) {
      if (!entry.access?.people?.[personId]) continue
      const {[personId]: _gone, ...rest} = entry.access.people
      this.spaces.set(id, {...entry, access: tidyAccess({...entry.access, people: rest})})
    }
    this.save()
  }

  private update(spaceId: string, change: (entry: Entry) => Entry) {
    const before = this.spaces.get(spaceId)
    const next = change(before ?? {})
    if (next.owner || next.access) this.spaces.set(spaceId, {...(next.owner ? {owner: next.owner} : {}), ...(next.access ? {access: next.access} : {})})
    else if (before) this.spaces.delete(spaceId)
    else return
    this.save()
  }

  private save() {
    fs.mkdirSync(path.dirname(this.file), {recursive: true})
    const temp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify({version: 2, spaces: Object.fromEntries(this.spaces), people: Object.fromEntries(this.persons)}))
    fs.renameSync(temp, this.file)
  }
}
