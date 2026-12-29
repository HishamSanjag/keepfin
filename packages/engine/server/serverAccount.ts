// The device's connection to a Keepfin Server on disk: `<userData>/server.json` says which server, person and library; the token is
// kept only encrypted with the platform's secret box. Forgetting the connection never touches the library.
import fs from 'node:fs/promises'
import path from 'node:path'
import type {SecretBox} from '../cloud/accounts.js'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import {ServerClient, enrollDevice, normalizeServerUrl, transportProblem} from './serverClient.js'
import {wirePlatform} from '../words.js'

export type ServerConnection = {url: string; serverId: string; personId: string; libraryId: string; deviceId: string; /** What the person typed to sign in (shown as who is connected). */ personName?: string; /** Every address of the server this computer knows (home, Tailscale, a name); `url` is the one that answered last. */ addresses: string[]; /** Paused: the sign-in and the library binding are kept, the link is off. */ paused?: boolean}
type Stored = ServerConnection & {v: 1; token: string}

export class ServerAccountError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ServerAccountError'
  }
}

export class ServerAccount {
  private readonly file: string

  constructor(private readonly options: {dir: string; box: SecretBox; platform?: string}) {
    this.file = path.join(options.dir, 'server.json')
  }

  /** Enrolls this device and keeps the connection. The password is used once and never kept. */
  async connect(url: string, deviceName: string, person: string, password: string): Promise<ServerConnection> {
    const {base, enrolled} = await this.enroll(url, deviceName, person, password)
    const connection: ServerConnection = {url: base, serverId: enrolled.serverId, personId: enrolled.personId, libraryId: enrolled.libraryId, deviceId: enrolled.deviceId, personName: person, addresses: [base]}
    await writeJsonAtomic(this.file, {v: 1, ...connection, token: this.sealed(enrolled.token)} satisfies Stored)
    return connection
  }

  /** Signs the kept connection in again as the same person; its addresses and everything else about it stay. */
  async signInAgain(url: string, deviceName: string, person: string, password: string): Promise<ServerConnection | undefined> {
    const {base, enrolled} = await this.enroll(url, deviceName, person, password)
    const kept = await this.read()
    if (kept && kept.serverId !== enrolled.serverId) throw new ServerAccountError('That is a different server. Leave the one this computer uses first.')
    if (kept && kept.personId !== enrolled.personId) throw new ServerAccountError(`Sign in as ${kept.personName ?? 'the same person'}. To use another person's library, leave the server first.`)
    await this.change((stored) => ({...stored, url: base, addresses: [...new Set([...normalizedAddresses(stored), base])], deviceId: enrolled.deviceId, token: this.sealed(enrolled.token)}))
    return this.connection()
  }

  private sealed(token: string): string {
    return this.options.box.encrypt(token).toString('base64')
  }

  private async enroll(url: string, deviceName: string, person: string, password: string) {
    const base = normalizeServerUrl(url)
    if (!base) throw new ServerAccountError('That is not an address of a server. Use something like http://192.168.1.20:8080.')
    const refused = transportProblem(base)
    if (refused) throw new ServerAccountError(refused)
    if (!this.options.box.available()) throw new ServerAccountError('This computer cannot keep the sign-in safe, so the server was not connected.')
    const enrolled = await enrollDevice(base, {name: deviceName, platform: this.options.platform ?? wirePlatform(), person, password})
    return {base, enrolled}
  }

  /** The kept connection, or undefined. */
  async connection(): Promise<ServerConnection | undefined> {
    const stored = await this.read()
    if (!stored) return undefined
    const {v: _v, token: _token, ...connection} = stored
    return {...connection, addresses: normalizedAddresses(stored)}
  }

  /** Pause (or resume) using the server: kept across restarts. */
  async setPaused(paused: boolean): Promise<void> {
    await this.change((stored) => ({...stored, paused: paused || undefined}))
  }

  /** Keeps the address that answered last (it is tried first next time). */
  async setUrl(url: string): Promise<void> {
    await this.change((stored) => ({...stored, url}))
  }

  /** Adds an address of the same server (already checked by the caller). */
  async addAddress(url: string): Promise<void> {
    await this.change((stored) => ({...stored, addresses: [...new Set([...normalizedAddresses(stored), url])]}))
  }

  /** Removes an address; the last one cannot go. */
  async removeAddress(url: string): Promise<void> {
    await this.change((stored) => {
      const all = normalizedAddresses(stored)
      const rest = all.filter((a) => a !== url)
      if (rest.length === all.length) return stored
      if (!rest.length) throw new ServerAccountError('The last address cannot be removed.')
      return {...stored, addresses: rest, url: stored.url === url ? rest[0] : stored.url}
    })
  }

  private async change(update: (stored: Stored) => Stored): Promise<void> {
    const stored = await this.read()
    if (stored) await writeJsonAtomic(this.file, update(stored))
  }

  /** A client for the kept connection (undefined when there is none or the token cannot be read). */
  async client(): Promise<ServerClient | undefined> {
    const stored = await this.read()
    if (!stored) return undefined
    try {
      return new ServerClient(stored.url, this.options.box.decrypt(Buffer.from(stored.token, 'base64')))
    } catch {
      return undefined
    }
  }

  /** Forgets the server on this device; the library and its files stay. */
  async disconnect(): Promise<void> {
    await fs.rm(this.file, {force: true})
  }

  private async read(): Promise<Stored | undefined> {
    const stored = await readJson<Stored>(this.file).catch(() => undefined)
    return stored?.v === 1 && typeof stored.url === 'string' && typeof stored.token === 'string' ? stored : undefined
  }
}

/** A connection saved with a single address reads as a list of one. */
function normalizedAddresses(stored: {url: string; addresses?: string[]}): string[] {
  const list = (stored.addresses ?? []).filter((a) => typeof a === 'string')
  return list.includes(stored.url) ? list : [stored.url, ...list]
}
