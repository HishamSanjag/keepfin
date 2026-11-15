// A Netscape cookies file read for what it says about sites, never for its values: which sites hold a live sign-in, whether a
// link's site is covered, and the file again without one site. Values stay in the file and are never returned.
import {allSites, siteByKey, signedIn} from '../../shared/core/signin.js'

/** One cookie line without its value. `raw` is the line as written, so a rewrite keeps the rest of the file exactly. */
export type CookieLine = {domain: string; name: string; expiry: number; raw: string}

export const HEADER = /^# (Netscape HTTP Cookie File|HTTP Cookie File)/
const HTTP_ONLY = '#HttpOnly_'

export function readCookieLines(text: string): CookieLine[] {
  const lines: CookieLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.startsWith(HTTP_ONLY) ? raw.slice(HTTP_ONLY.length) : raw
    if (!line || line.startsWith('#')) continue
    const parts = line.split('\t')
    if (parts.length < 7) continue
    lines.push({domain: parts[0], name: parts[5], expiry: Number(parts[4]) || 0, raw})
  }
  return lines
}

const bare = (domain: string) => domain.replace(/^\./, '').toLowerCase()
const inDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`)

/** The sites (core keys) with a live sign-in in these cookies. */
export function signedSites(lines: CookieLine[], nowSeconds: number): string[] {
  return allSites()
    .filter((site) => signedIn(site.key, lines, nowSeconds))
    .map((site) => site.key)
}

/** Whether any cookie belongs to the host of [url]. */
export function coversUrl(lines: readonly CookieLine[], url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  return lines.some((line) => inDomain(host, bare(line.domain)))
}

/** The file's text without the cookies of one site, or undefined when nothing is left. */
export function withoutSite(text: string, siteKey: string): string | undefined {
  const site = siteByKey(siteKey)
  if (!site) throw new Error('Unknown website.')
  const domains = site.domains.map(bare)
  const drop = new Set(readCookieLines(text).filter((line) => domains.some((domain) => inDomain(bare(line.domain), domain))).map((line) => line.raw))
  const kept = text.split(/\r?\n/).filter((raw) => !drop.has(raw))
  const left = readCookieLines(kept.join('\n'))
  return left.length ? `${kept.join('\n').replace(/\n*$/, '')}\n` : undefined
}
