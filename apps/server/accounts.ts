import {randomBytes, scrypt, timingSafeEqual} from 'node:crypto'
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'

/** The two switches a person has; what they may do with a space is decided by whose it is and how far it is shared. */
export type Permissions = {download: boolean; upload: boolean}
export type Role = 'owner' | 'person'
/** [storageLimit] is in bytes; absent means no limit. */
export type Person = {id: string; name: string; role: Role; permissions: Permissions; created: number; passwordHash: string; storageLimit?: number}
export type PublicPerson = Omit<Person, 'passwordHash'>

/** A problem with a name or password that is written for the person who caused it. */
export class AccountError extends Error {}

export const MIN_PASSWORD = 1
export const MAX_PASSWORD = 256
const N = 2 ** 15
const R = 8
const P = 1
const MAXMEM = 64 * 1024 * 1024

export const allPermissions = (): Permissions => ({download: true, upload: true})
export const noPermissions = (): Permissions => ({download: false, upload: false})

/** Permissions as an earlier version saved them (four switches; uploading was "addFiles") in today's two. A missing switch is on. */
export function readPermissions(saved: unknown): Permissions {
  const old = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {}
  const on = (value: unknown) => (typeof value === 'boolean' ? value : true)
  return {download: on(old.download), upload: on(old.upload ?? old.addFiles)}
}

export function publicPerson(person: Person): PublicPerson {
  const {passwordHash: _hash, ...rest} = person
  return {...rest, permissions: {...rest.permissions}}
}

const derive = (password: string, salt: Buffer, n: number, r: number, p: number, length: number) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, length, {N: n, r, p, maxmem: MAXMEM}, (error, key) => (error ? reject(error) : resolve(key))),
  )

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, N, R, P, 64)
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`
}

async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$')
  if (kind !== 'scrypt' || !key) return false
  const expected = Buffer.from(key, 'base64')
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function checkNewPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw new AccountError('Enter a password.')
  if (password.length > MAX_PASSWORD) throw new AccountError(`The password can be at most ${MAX_PASSWORD} characters.`)
}

function cleanName(name: unknown): string {
  const text = typeof name === 'string' ? name.trim() : ''
  if (text.length < 1 || text.length > 64) throw new AccountError('The name needs 1 to 64 characters.')
  return text
}

function cleanPermissions(input: Partial<Permissions> | undefined, base: Permissions): Permissions {
  const out = {...base}
  for (const key of Object.keys(out) as (keyof Permissions)[]) if (typeof input?.[key] === 'boolean') out[key] = input[key]
  return out
}

export type NewPerson = {name: string; password: string; role?: Role; permissions?: Partial<Permissions>}
/** [storageLimit]: bytes, or null to remove the limit. */
export type PersonChanges = {name?: string; role?: Role; permissions?: Partial<Permissions>; storageLimit?: number | null}

export const MAX_STORAGE_LIMIT = 2 ** 50

/** A saved limit as a number of bytes, or undefined for none (anything that is not a positive whole number is no limit). */
export function readStorageLimit(saved: unknown): number | undefined {
  return typeof saved === 'number' && Number.isSafeInteger(saved) && saved > 0 && saved <= MAX_STORAGE_LIMIT ? saved : undefined
}

/** The household's people, kept in `<dir>/accounts.json`. `by` is always the id of the person acting. */
export class Accounts {
  private readonly file: string
  private people: Person[] = []
  private dummy?: Promise<string>

  constructor({dir}: {dir: string}) {
    this.file = path.join(dir, 'accounts.json')
    this.reload()
  }

  /** Reads the file again: another process may have changed it (the reset-password command). Returns whose password that changed. */
  reload(): string[] {
    const before = new Map(this.people.map((person) => [person.id, person.passwordHash]))
    this.people = readJson<{people: Person[]}>(this.file, {people: []}).people.map(({storageLimit, ...person}) => ({...person, permissions: readPermissions(person.permissions), ...(readStorageLimit(storageLimit) ? {storageLimit: readStorageLimit(storageLimit)} : {})}))
    return this.people.filter((person) => before.has(person.id) && before.get(person.id) !== person.passwordHash).map((person) => person.name)
  }

  needsSetup(): boolean {
    return this.people.length === 0
  }

  async createOwner(name: string, password: string): Promise<Person> {
    if (!this.needsSetup()) throw new AccountError('Keepfin Server is already set up.')
    const clean = cleanName(name)
    checkNewPassword(password)
    const hash = await hashPassword(password)
    if (!this.needsSetup()) throw new AccountError('Keepfin Server is already set up.')
    return this.insert({name: clean, role: 'owner', permissions: allPermissions(), passwordHash: hash})
  }

  async add(by: string, input: NewPerson): Promise<Person> {
    this.requireOwner(by)
    const name = cleanName(input.name)
    this.requireFreeName(name)
    checkNewPassword(input.password)
    const role: Role = input.role === 'owner' ? 'owner' : 'person'
    const hash = await hashPassword(input.password)
    this.requireFreeName(name)
    const permissions = role === 'owner' ? allPermissions() : cleanPermissions(input.permissions, allPermissions())
    return this.insert({name, role, permissions, passwordHash: hash})
  }

  update(by: string, id: string, changes: PersonChanges): Person {
    this.requireOwner(by)
    const person = this.require(id)
    const next = {...person}
    if (changes.name !== undefined) {
      next.name = cleanName(changes.name)
      this.requireFreeName(next.name, id)
    }
    if (changes.role !== undefined) {
      if (changes.role !== 'owner' && changes.role !== 'person') throw new AccountError('That role is not known.')
      if (person.role === 'owner' && changes.role !== 'owner' && this.owners() === 1) throw new AccountError('There must always be an owner.')
      next.role = changes.role
    }
    next.permissions = next.role === 'owner' ? allPermissions() : cleanPermissions(changes.permissions, person.permissions)
    if (changes.storageLimit !== undefined) {
      if (changes.storageLimit === null) delete next.storageLimit
      else if (readStorageLimit(changes.storageLimit)) next.storageLimit = changes.storageLimit
      else throw new AccountError('Enter a size above zero, or leave it empty for no limit.')
    }
    this.people = this.people.map((p) => (p.id === id ? next : p))
    this.save()
    return next
  }

  async setPassword(by: string, id: string, password: string): Promise<void> {
    const actor = this.require(by)
    if (actor.role !== 'owner' && actor.id !== id) throw new AccountError('Only the owner can change someone else’s password.')
    const person = this.require(id)
    checkNewPassword(password)
    const hash = await hashPassword(password)
    this.people = this.people.map((p) => (p.id === person.id ? {...p, passwordHash: hash} : p))
    this.save()
  }

  /** Throws the reason a person cannot be removed, or nothing; remove() asks it first. */
  checkRemove(by: string, id: string): void {
    this.requireOwner(by)
    const person = this.require(id)
    if (person.role === 'owner' && this.owners() === 1) throw new AccountError('The last owner cannot be removed.')
  }

  remove(by: string, id: string): void {
    this.checkRemove(by, id)
    this.people = this.people.filter((p) => p.id !== id)
    this.save()
  }

  /** The person whose name and password match; the work is the same when the name is unknown. */
  async verify(name: string, password: string): Promise<Person | undefined> {
    const wanted = typeof name === 'string' ? name.trim().toLowerCase() : ''
    const person = this.people.find((p) => p.name.toLowerCase() === wanted)
    const text = typeof password === 'string' && password.length <= MAX_PASSWORD ? password : ''
    this.dummy ??= hashPassword('keepfin-unknown-person')
    const ok = await checkPassword(text, person?.passwordHash ?? (await this.dummy))
    return person && ok && text === password ? person : undefined
  }

  list(): PublicPerson[] {
    return this.people.map(publicPerson)
  }

  get(id: string): PublicPerson | undefined {
    const person = this.people.find((p) => p.id === id)
    return person && publicPerson(person)
  }

  private owners() {
    return this.people.filter((p) => p.role === 'owner').length
  }

  private require(id: string): Person {
    const person = this.people.find((p) => p.id === id)
    if (!person) throw new AccountError('That person was not found.')
    return person
  }

  private requireOwner(by: string) {
    if (this.people.find((p) => p.id === by)?.role !== 'owner') throw new AccountError('Only the owner can do this.')
  }

  private requireFreeName(name: string, except?: string) {
    const lower = name.toLowerCase()
    if (this.people.some((p) => p.id !== except && p.name.toLowerCase() === lower)) throw new AccountError('Someone already has that name.')
  }

  private insert(fields: Omit<Person, 'id' | 'created'>): Person {
    const person: Person = {id: randomBytes(16).toString('hex'), created: Date.now(), ...fields}
    this.people = [...this.people, person]
    this.save()
    return person
  }

  private save() {
    writeJsonAtomic(this.file, {people: this.people})
  }
}
