// Finding a Keepfin Server without typing its address: ask this computer, the home network and the Tailscale devices that are online.
// A server is recognised by its sign-in-free `GET /api/v1/hello` answering product "Keepfin Server"; anything else is ignored.
import http from 'node:http'
import net from 'node:net'
import type {FoundServer} from '../../shared/serverMode.js'
import {eligibleInterfaces, type EligibleInterface} from '../net/discovery.js'
import {hostsToScan, pool, SCAN_CONCURRENCY, SCAN_CONNECT_MS} from '../net/scan.js'
import {tailscaleStatusReader, type StatusReader, type TailscalePeer} from '../net/tailscale.js'

export const SERVER_PORT = 8420
const HELLO_MS = 1500
/** The whole search stops after this long. */
const TOTAL_MS = 8000

export interface Hello {
  version: string
  setup: boolean
}

/** The two network calls of a search; tests replace them. */
export interface FindLayer {
  connect(host: string, port: number, timeoutMs: number): Promise<boolean>
  /** What the server says at /api/v1/hello, or undefined when it is not a Keepfin Server or too slow. */
  hello(host: string, port: number, timeoutMs: number): Promise<Hello | undefined>
}

export function parseHello(body: unknown): Hello | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined
  const b = body as Record<string, unknown>
  if (b.product !== 'Keepfin Server') return undefined
  return {version: typeof b.version === 'string' ? b.version.slice(0, 40) : '', setup: b.setup === true}
}

export function realFindLayer(): FindLayer {
  return {
    connect: (host, port, timeoutMs) =>
      new Promise<boolean>((resolve) => {
        const socket = net.connect({host, port})
        const end = (ok: boolean) => {
          clearTimeout(timer)
          socket.destroy()
          resolve(ok)
        }
        const timer = setTimeout(() => end(false), timeoutMs)
        timer.unref?.()
        socket.once('connect', () => end(true))
        socket.once('error', () => end(false))
      }),
    hello: (host, port, timeoutMs) =>
      new Promise<Hello | undefined>((resolve) => {
        const request = http.get({host, port, path: '/api/v1/hello', timeout: timeoutMs, headers: {accept: 'application/json'}}, (response) => {
          let text = ''
          response.setEncoding('utf8')
          response.on('data', (chunk: string) => {
            text += chunk
            if (text.length > 4096) request.destroy()
          })
          response.on('end', () => {
            try {
              resolve(parseHello(JSON.parse(text)))
            } catch {
              resolve(undefined)
            }
          })
          response.on('error', () => resolve(undefined))
        })
        request.on('timeout', () => request.destroy())
        request.on('error', () => resolve(undefined))
      }),
  }
}

export interface FindOptions {
  interfaces: EligibleInterface[]
  tailscalePeers?: TailscalePeer[]
  port?: number
  connectMs?: number
  helloMs?: number
  concurrency?: number
  signal?: AbortSignal
  layer: FindLayer
}

/** This computer first (the server may run in Docker here), then the home network, then Tailscale. */
export async function findServers(options: FindOptions): Promise<FoundServer[]> {
  const port = options.port ?? SERVER_PORT
  const timeout = AbortSignal.timeout(TOTAL_MS)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  const groups: Record<FoundServer['route'], FoundServer[]> = {this: [], lan: [], tailscale: []}
  const probe = async (host: string, shown: string, route: FoundServer['route']) => {
    if (!(await options.layer.connect(host, port, options.connectMs ?? SCAN_CONNECT_MS).catch(() => false))) return
    const hello = await options.layer.hello(host, port, options.helloMs ?? HELLO_MS).catch(() => undefined)
    if (hello && !signal.aborted) groups[route].push({url: `http://${shown}:${port}`, ...hello, route})
  }
  const limit = options.concurrency ?? SCAN_CONCURRENCY
  await probe('127.0.0.1', 'localhost', 'this')
  await pool(hostsToScan(options.interfaces), limit, (host) => probe(host, host, 'lan'), signal)
  const peers = (options.tailscalePeers ?? []).filter((p) => p.online)
  await pool(peers, limit, (peer) => probe(peer.address, peer.name || peer.address, 'tailscale'), signal)
  const seen = new Set<string>()
  return [...groups.this, ...groups.lan, ...groups.tailscale].filter((s) => !seen.has(s.url) && !!seen.add(s.url))
}

/** The search the app runs: this PC's real adapters and Tailscale's own list of devices. */
export async function findServersHere(status: StatusReader = tailscaleStatusReader(), signal?: AbortSignal): Promise<FoundServer[]> {
  const tailscale = await status().catch(() => undefined)
  const own = tailscale?.address
  const tailscalePeers = tailscale?.running ? tailscale.peers.filter((p) => p.address !== own).slice(0, 64) : []
  return findServers({interfaces: eligibleInterfaces(), tailscalePeers, layer: realFindLayer(), signal})
}
