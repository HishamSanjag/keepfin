// Each person's own site sign-ins on a server: one cookies file per person. Nothing here returns a cookie value; a caller learns
// which sites are signed in, and the engine is handed a file path only for the person the job belongs to.
import fs from 'node:fs'
import path from 'node:path'
import {allSites, siteByKey} from '../../shared/core/signin.js'
import type {SignInState} from '../../shared/contracts.js'
import type {CookieSource} from '../../shared/policy.js'
import {coversUrl, HEADER, readCookieLines, signedSites, withoutSite, type CookieLine} from './cookieFile.js'

/** The biggest cookies file accepted (the same limit the desktop import has). */
export const MAX_COOKIES_BYTES = 2_000_000

export type PersonalSignInsDeps = {
  /** Where a person's cookies file is; the first person's is the queue's own file, everyone else's sits in their own folder. */
  fileOf(personId: string): string
  primary(): string
  /** "Members may use the server's sign-ins". */
  shared(): boolean
  now?(): number
}

export class PersonalSignIns {
  private readonly seen = new Map<string, {stamp: string; lines: CookieLine[]}>()

  constructor(private readonly deps: PersonalSignInsDeps) {}

  private now = () => this.deps.now?.() ?? Math.floor(Date.now() / 1000)

  /** The cookies in a file (an unreadable or missing file holds none), read again only when the file changed. */
  private lines(file: string): CookieLine[] {
    try {
      const stat = fs.statSync(file)
      const stamp = `${stat.mtimeMs}:${stat.size}`
      const known = this.seen.get(file)
      if (known?.stamp === stamp) return known.lines
      const lines = readCookieLines(fs.readFileSync(file, 'utf8'))
      this.seen.set(file, {stamp, lines})
      return lines
    } catch {
      this.seen.delete(file)
      return []
    }
  }

  /** Keeps a Netscape cookies file as the person's own sign-ins (replacing the earlier file). Returns the signed-in site names. */
  save(personId: string, text: string): string[] {
    if (Buffer.byteLength(text) > MAX_COOKIES_BYTES) throw new Error('Cookie file is too large.')
    if (!HEADER.test(text)) throw new Error('Choose a Netscape-format cookies.txt file.')
    const file = this.deps.fileOf(personId)
    fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700})
    const temp = `${file}.tmp`
    fs.writeFileSync(temp, text, {mode: 0o600})
    fs.renameSync(temp, file)
    return this.names(personId)
  }

  /** Takes one site out of the person's sign-ins. Returns false when they had nothing for it. */
  removeSite(personId: string, siteKey: string): boolean {
    if (!siteByKey(siteKey)) throw new Error('Unknown website.')
    const file = this.deps.fileOf(personId)
    let text: string
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      return false
    }
    const next = withoutSite(text, siteKey)
    if (next === text) return false
    if (next === undefined) fs.rmSync(file, {force: true})
    else fs.writeFileSync(file, next, {mode: 0o600})
    return true
  }

  clear(personId: string): void {
    fs.rmSync(this.deps.fileOf(personId), {force: true})
  }

  /** The names of the sites the person is signed in to with their own file (for the log). */
  names(personId: string): string[] {
    const live = new Set(signedSites(this.lines(this.deps.fileOf(personId)), this.now()))
    return allSites().filter((site) => live.has(site.key)).map((site) => site.name)
  }

  /** Which sites are signed in, and which of the rest the server's sign-ins cover for this person. */
  state(personId: string): SignInState {
    const own = new Set(signedSites(this.lines(this.deps.fileOf(personId)), this.now()))
    const server = personId !== this.deps.primary() && this.deps.shared() ? new Set(signedSites(this.lines(this.deps.fileOf(this.deps.primary())), this.now())) : new Set<string>()
    return {
      canKeep: true,
      sites: allSites().map((site) => ({key: site.key, name: site.name, signedIn: own.has(site.key), ...(!own.has(site.key) && server.has(site.key) ? {viaServer: true} : {}), ...(site.hint ? {hint: site.hint} : {})})),
    }
  }

  /** The cookies a member's engine request for [url] uses: their own file, else (when allowed) the first person's if it covers the link's site. */
  sourceFor(personId: string, url?: string): CookieSource | undefined {
    const own = this.deps.fileOf(personId)
    const mine = this.lines(own)
    if (mine.length && (!url || coversUrl(mine, url))) return {file: own}
    if (this.deps.shared() && url) {
      const theirs = this.deps.fileOf(this.deps.primary())
      if (coversUrl(this.lines(theirs), url)) return {file: theirs}
    }
    return mine.length ? {file: own} : undefined
  }
}
