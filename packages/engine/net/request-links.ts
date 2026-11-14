// The links a request carries, checked with the network guard (a shell that takes requests from other people turns this on).
import dns from 'node:dns'
import {guardUrl, type GuardDeps} from './guard.js'

const LINK: Record<string, string[]> = {
  inspect: ['url'],
  enqueue: ['url'],
  findMusicVideo: ['url'],
  startDiscovery: ['url'],
  songOfLink: ['url'],
  setMusicChoice: ['url'],
  musicAlternates: ['url'],
}
const LISTS: Record<string, string[]> = {enqueueDiscovered: ['urls'], musicAlternates: ['urls'], libraryMatch: ['urls']}

const noHop: GuardDeps['hop'] = async () => ({status: 200})

/** Throws the guard's plain error for a link that leads to a private address. A list is checked by address only (no request per entry). */
export async function guardRequestLinks(request: {op: string} & Record<string, unknown>, deps: GuardDeps = {}): Promise<void> {
  for (const field of LINK[request.op] ?? []) {
    const value = request[field]
    if (typeof value === 'string') await guardUrl(value, deps)
  }
  const choice = request.musicChoice as {matchedUrl?: unknown} | undefined
  if (request.op === 'setMusicChoice' && typeof choice?.matchedUrl === 'string') await guardUrl(choice.matchedUrl, deps)
  const cache = new Map<string, Promise<string[]>>()
  const resolve = (host: string) => {
    let found = cache.get(host)
    if (!found) cache.set(host, (found = (deps.resolve ?? defaultResolve)(host)))
    return found
  }
  for (const field of LISTS[request.op] ?? []) {
    const list = request[field]
    if (!Array.isArray(list)) continue
    for (const value of list) if (typeof value === 'string') await guardUrl(value, {...deps, resolve, hop: noHop})
  }
}

async function defaultResolve(host: string): Promise<string[]> {
  return (await dns.promises.lookup(host, {all: true, verbatim: true})).map((a) => a.address)
}
