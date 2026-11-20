// The device's connection to a Keepfin Server on disk: `<userData>/server.json` says which server, person and library; the token is
// kept only encrypted with the platform's secret box. Forgetting the connection never touches the library.
import fs from 'node:fs/promises'
import path from 'node:path'
import type {SecretBox} from '../cloud/accounts.js'
import {readJson, writeJsonAtomic} from '../store/atomic.js'
import {ServerClient, enrollDevice, normalizeServerUrl} from './serverClient.js'

export type ServerConnection = {url: string; serverId: string; personId: string; libraryId: string; deviceId: string; /** What the person typed to sign in (shown as who is connected). */ personName?: string}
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
    const base = normalizeServerUrl(url)
    if (!base) throw new ServerAccountError('That is not an address of a server. Use something like http://192.168.1.20:8080.')
    if (!this.options.box.available()) throw new ServerAccountError('This computer cannot keep the sign-in safe, so the server was not connected.')
    const enrolled = await enrollDevice(base, {name: deviceName, platform: this.options.platform ?? 'windows', person, password})
    const connection: ServerConnection = {url: base, serverId: enrolled.serverId, personId: enrolled.personId, libraryId: enrolled.libraryId, deviceId: enrolled.deviceId, personName: person}
    await writeJsonAtomic(this.file, {v: 1, ...connection, token: this.options.box.encrypt(enrolled.token).toString('base64')} satisfies Stored)
    return connection
  }

  /** The kept connection, or undefined. */
  async connection(): Promise<ServerConnection | undefined> {
    const stored = await this.read()
    if (!stored) return undefined
    const {v: _v, token: _token, ...connection} = stored
    return connection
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
