import {createHash, randomBytes} from 'node:crypto'
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'

export type SessionKind = 'browser' | 'device'
export type SessionInfo = {id: string; personId: string; kind: SessionKind; label: string; address: string; created: number; lastSeen: number}
type Stored = SessionInfo & {tokenHash: string}

export const COOKIE_NAME = 'keepfin_session'
export const BROWSER_LIFETIME_MS = 30 * 24 * 3600_000
const REFRESH_AFTER_MS = 3600_000
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/** Sign-ins kept in `<dir>/sessions.json`; only a hash of each token is stored. */
export class Sessions {
  private readonly file: string
  private readonly now: () => number
  private items: Stored[] = []

  constructor({dir, now}: {dir: string; now?: () => number}) {
    this.file = path.join(dir, 'sessions.json')
    this.now = now ?? Date.now
    this.reload()
  }

  /** Reads the file again: another process may have changed it (the reset-password command). */
  reload(): void {
    this.items = readJson<{sessions: Stored[]}>(this.file, {sessions: []}).sessions
  }

  create(personId: string, info: {kind: SessionKind; label: string; address: string}): string {
    const token = randomBytes(32).toString('base64url')
    const now = this.now()
    this.items.push({
      id: randomBytes(8).toString('hex'),
      tokenHash: sha256(token),
      personId,
      kind: info.kind,
      label: info.label.slice(0, 80),
      address: info.address.slice(0, 64),
      created: now,
      lastSeen: now,
    })
    this.save()
    return token
  }

  lookup(token: string): {personId: string; id: string; kind: SessionKind} | undefined {
    if (typeof token !== 'string' || token.length === 0 || token.length > 128) return undefined
    const hash = sha256(token)
    const found = this.items.find((s) => s.tokenHash === hash)
    if (!found) return undefined
    const now = this.now()
    if (found.kind === 'browser') {
      if (now - found.lastSeen > BROWSER_LIFETIME_MS) {
        this.items = this.items.filter((s) => s !== found)
        this.save()
        return undefined
      }
      if (now - found.lastSeen > REFRESH_AFTER_MS) {
        found.lastSeen = now
        this.save()
      }
    }
    return {personId: found.personId, id: found.id, kind: found.kind}
  }

  list(personId: string): SessionInfo[] {
    return this.items.filter((s) => s.personId === personId).map(({tokenHash: _hash, ...info}) => info)
  }

  revoke(id: string): boolean {
    return this.drop((s) => s.id === id)
  }

  revokeAll(personId: string): boolean {
    return this.drop((s) => s.personId === personId)
  }

  /** Signs a person out everywhere except one session (after a password change). */
  revokeOthers(personId: string, keepId: string): boolean {
    return this.drop((s) => s.personId === personId && s.id !== keepId)
  }

  /** Signs a removed person out everywhere. */
  revokePerson(personId: string): boolean {
    return this.revokeAll(personId)
  }

  private drop(match: (s: Stored) => boolean): boolean {
    const before = this.items.length
    this.items = this.items.filter((s) => !match(s))
    if (this.items.length === before) return false
    this.save()
    return true
  }

  private save() {
    writeJsonAtomic(this.file, {sessions: this.items})
  }
}

/** Without maxAgeSeconds the cookie ends when the browser closes. */
export function sessionCookie(token: string, {secure, maxAgeSeconds}: {secure: boolean; maxAgeSeconds?: number}): string {
  const maxAge = maxAgeSeconds === undefined ? '' : `; Max-Age=${Math.floor(maxAgeSeconds)}`
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/${maxAge}${secure ? '; Secure' : ''}`
}

export const clearCookie = (secure = false): string => sessionCookie('', {secure, maxAgeSeconds: 0})

export function readCookie(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === COOKIE_NAME) return part.slice(at + 1).trim() || undefined
  }
  return undefined
}
