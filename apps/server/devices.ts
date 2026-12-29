// Apps that sync with this server: each one holds a long-lived token (only its SHA-256 is kept) in `<data>/devices.json`.
// A revoked device stays in the file without its token, so its next request can be told it was removed (410), not just unknown (401).
import {createHash, randomBytes, randomUUID} from 'node:crypto'
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'

export type DeviceInfo = {id: string; personId: string; name: string; platform: string; createdAt: number; lastSeenAt: number}
type Stored = DeviceInfo & {tokenHash: string; publicKey?: string; revokedAt?: number}
type Lookup = {state: 'ok'; device: DeviceInfo} | {state: 'revoked'; device: DeviceInfo}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const SAVE_SEEN_EVERY_MS = 60_000

export class Devices {
  readonly serverId: string
  /** New at every start: a device that sees it change knows the server restarted (maybe from a backup) and asks again what the server holds. */
  readonly bootId = randomUUID()
  private readonly file: string
  private readonly now: () => number
  private readonly mirror: string | undefined
  private items: Stored[] = []
  private seenSaved = 0
  private readonly listeners = new Set<(device: DeviceInfo) => void>()

  /**
   * [mirror] is a second file for the revocations, kept in the media folder: a config folder restored from an older backup would otherwise
   * bring back a device that was revoked since (spec 1.5). A revocation is never undone, so merging it back in is always right.
   */
  constructor({dir, now, mirror}: {dir: string; now?: () => number; mirror?: string}) {
    this.file = path.join(dir, 'devices.json')
    this.mirror = mirror
    this.now = now ?? Date.now
    const saved = this.read()
    this.items = saved.devices ?? []
    this.serverId = saved.serverId ?? randomUUID()
    const revoked = mirror ? readJson<Record<string, number>>(mirror, {}) : {}
    let changed = !saved.serverId
    for (const device of this.items) {
      if (!device.revokedAt && revoked[device.id]) {
        device.revokedAt = revoked[device.id]
        changed = true
      }
    }
    if (changed) this.save()
  }

  private read() {
    return readJson<{serverId?: string; devices?: Stored[]}>(this.file, {})
  }

  /** Takes in what another process wrote (the reset-password command); a device it signed out is cut off now. */
  reload(): void {
    const before = this.items
    this.items = this.read().devices ?? []
    const live = new Set(this.items.filter((d) => !d.revokedAt).map((d) => d.id))
    for (const device of before) if (!device.revokedAt && !live.has(device.id)) this.cutOff(device)
  }

  enroll(personId: string, input: {name: string; platform: string; publicKey?: string}): {device: DeviceInfo; token: string} {
    const token = randomBytes(32).toString('base64url')
    const now = this.now()
    const stored: Stored = {
      id: randomBytes(8).toString('hex'),
      personId,
      name: input.name.slice(0, 80),
      platform: input.platform.slice(0, 40),
      createdAt: now,
      lastSeenAt: now,
      tokenHash: sha256(token),
      ...(input.publicKey ? {publicKey: input.publicKey.slice(0, 1024)} : {}),
    }
    this.items.push(stored)
    this.save()
    return {device: publicOf(stored), token}
  }

  /** Who holds this token: undefined when nobody ever did. */
  lookup(token: string): Lookup | undefined {
    if (typeof token !== 'string' || token.length === 0 || token.length > 128) return undefined
    const hash = sha256(token)
    const found = this.items.find((d) => d.tokenHash === hash)
    if (!found) return undefined
    if (found.revokedAt) return {state: 'revoked', device: publicOf(found)}
    const now = this.now()
    found.lastSeenAt = now
    if (now - this.seenSaved > SAVE_SEEN_EVERY_MS) {
      this.seenSaved = now
      this.save()
    }
    return {state: 'ok', device: publicOf(found)}
  }

  get(id: string): DeviceInfo | undefined {
    const found = this.items.find((d) => d.id === id && !d.revokedAt)
    return found && publicOf(found)
  }

  list(personId: string): DeviceInfo[] {
    return this.items.filter((d) => d.personId === personId && !d.revokedAt).map(publicOf)
  }

  /** Takes a device's token away; true when it was in use. */
  revoke(id: string): boolean {
    const found = this.items.find((d) => d.id === id && !d.revokedAt)
    if (!found) return false
    this.markRevoked(found)
    this.save()
    return true
  }

  /** A removed person's devices all stop working. */
  revokePerson(personId: string): number {
    const live = this.items.filter((d) => d.personId === personId && !d.revokedAt)
    for (const device of live) this.markRevoked(device)
    if (live.length) this.save()
    return live.length
  }

  /** The person's password changed: their apps have to sign in again (401, "Sign in again"), unlike a removed device (410). */
  signOutPerson(personId: string): number {
    const out = this.items.filter((d) => d.personId === personId && !d.revokedAt)
    if (!out.length) return 0
    this.items = this.items.filter((d) => !out.includes(d))
    this.save()
    for (const device of out) this.remember(device)
    for (const device of out) this.cutOff(device)
    return out.length
  }

  onRevoked(listener: (device: DeviceInfo) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private markRevoked(device: Stored) {
    device.revokedAt = this.now()
    this.remember(device)
    this.cutOff(device)
  }

  private remember(device: Stored) {
    if (this.mirror) writeJsonAtomic(this.mirror, {...readJson<Record<string, number>>(this.mirror, {}), [device.id]: this.now()})
  }

  private cutOff(device: Stored) {
    for (const listener of [...this.listeners]) listener(publicOf(device))
  }

  private save() {
    writeJsonAtomic(this.file, {serverId: this.serverId, devices: this.items})
  }
}

const publicOf = ({tokenHash: _hash, publicKey: _key, revokedAt: _revoked, ...info}: Stored): DeviceInfo => info
