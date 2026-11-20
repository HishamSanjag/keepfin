// The server as the "device" of a Combine (merge/types.ts MergeNet): the person's library on the server is the library to join, and
// this computer's library is described into it afterwards, so the existing Combine flow runs against a server unchanged.
import {formatVector, parseVector} from '../net/segments.js'
import {runJoin} from '../net/join.js'
import type {MergeNet} from '../merge/types.js'
import type {ServerClient} from './serverClient.js'

export const SERVER_DEVICE_ID = 'server'

export interface ServerMergeNetDeps {
  client: Pick<ServerClient, 'request' | 'asPeer'>
  /** The person's library on the server and the name shown for it. */
  libraryId: string
  serverName: string
  /** The name of the library that this computer already holds as [libraryId] (a profile), if any. */
  holds(libraryId: string): string | undefined
  /** The link is connected right now. */
  online(): boolean
  /** Makes the link sync at once (so what a merge wrote reaches the server). */
  syncNow?(): void
}

export function serverMergeNet(deps: ServerMergeNetDeps): MergeNet {
  const only = (deviceId: string) => deviceId === SERVER_DEVICE_ID
  return {
    offer: (deviceId) => (only(deviceId) && !deps.holds(deps.libraryId) ? {libraryId: deps.libraryId, name: deps.serverName} : undefined),
    deviceName: (deviceId) => (only(deviceId) ? deps.serverName : ''),
    online: (deviceId) => only(deviceId) && deps.online(),
    gap: (deviceId) => (only(deviceId) && deps.holds(deps.libraryId) ? 'held' : undefined),
    join: (deviceId, libraryId, name, target, onProgress, signal) =>
      runJoin({client: deps.client.asPeer(), peerId: deviceId, libraryId, name, target: target.root, records: target.records, recordFile: target.recordFile, onProgress: (p) => onProgress?.(p.segments), signal}),
    holds: deps.holds,
    async published(libraryId, actor, seq, timeoutMs) {
      if (libraryId !== deps.libraryId) return false
      const end = Date.now() + timeoutMs
      for (;;) {
        deps.syncNow?.()
        if (((await serverVector(deps, libraryId, formatVector(new Map([[actor, seq]]))).catch(() => undefined))?.get(actor) ?? 0) >= seq) return true
        if (Date.now() >= end) return false
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    },
    // the server signs no members, so there is nobody to tell that this actor leaves
    leave: async (deviceId) => only(deviceId),
    reachable: (libraryId) => libraryId === deps.libraryId && deps.online(),
  }
}

/** The server's version vector, read from the headers of a segments answer (the body is dropped). */
async function serverVector(deps: ServerMergeNetDeps, libraryId: string, have: string): Promise<Map<string, number> | undefined> {
  const response = await deps.client.request('GET', `/v1/libraries/${libraryId}/segments?vector=${encodeURIComponent(have)}`, {timeoutMs: 10_000})
  response.res.destroy()
  const header = response.headers['x-keepfin-vector']
  return response.status === 200 && typeof header === 'string' ? (parseVector(header) ?? undefined) : undefined
}
