// The Windows app's connection to a Keepfin Server: the same shape as the device client (net/client.ts), so the sync code that talks to a
// paired device runs unchanged. Paths of the device protocol are mapped to the server's routes and every request carries the device's token.
import http from 'node:http'
import https from 'node:https'
import type {Readable} from 'node:stream'
import WebSocket from 'ws'
import {PeerHttpError, collect, type ClientResponse, type PeerClient} from '../net/client.js'

/** The server removed this device (or its person): the app forgets the server and keeps its own library. */
export class DeviceRemoved extends Error {
  constructor() {
    super('This device was removed from the server.')
    this.name = 'DeviceRemoved'
  }
}

/** The server does not know this device's token. */
export class NotSignedIn extends Error {
  constructor() {
    super('This device is not signed in to the server.')
    this.name = 'NotSignedIn'
  }
}

/** The address a person typed, as an http(s) base without a trailing slash; undefined when it is not one. */
export function normalizeServerUrl(text: string): string | undefined {
  const typed = text.trim()
  if (!typed) return undefined
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return undefined
  }
}

export const HTTPS_NEEDED = 'This address needs https. Use https://, a home-network address, or a Tailscale address.'

/** Plain http carries a token or a password: allowed only on the home network, this computer or Tailscale (spec S12). */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.ts.net')) return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!v4) return false
  const [a, b] = [Number(v4[1]), Number(v4[2])]
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)
}

/** Why this address must not be used (plain words), or undefined when it may be: https always; http only to a private or Tailscale address. */
export function transportProblem(url: string): string | undefined {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') return undefined
    return parsed.protocol === 'http:' && isPrivateHost(parsed.hostname) ? undefined : HTTPS_NEEDED
  } catch {
    return HTTPS_NEEDED
  }
}

export type ServerRequestOptions = {json?: unknown; body?: Buffer | string | Readable; contentLength?: number; headers?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal}

/** `/v1/...` of the device protocol becomes the server's `/api/v1/sync/...`; other paths are used as they are. */
export const serverPath = (p: string) => (p.startsWith('/v1/') ? `/api/v1/sync/${p.slice(4)}` : p)

/** The shared pull is a GET with the vector in the URL; a server takes it as a POST body, which no proxy limits like a URL. */
const PULL = /^(\/v1\/libraries\/[^/?]+\/segments)\?vector=(.*)$/s
export function pullAsPost(method: string, p: string, options: ServerRequestOptions): {method: string; path: string; options: ServerRequestOptions} {
  const match = method === 'GET' ? PULL.exec(p) : null
  if (!match) return {method, path: p, options}
  return {method: 'POST', path: `${match[1]}/pull`, options: {...options, json: {vector: decodeURIComponent(match[2])}}}
}

const newAgent = (base: URL) => new (base.protocol === 'https:' ? https.Agent : http.Agent)({keepAlive: true, maxSockets: 4, keepAliveMsecs: 15_000})

export class ServerClient {
  private base: URL
  private agent: http.Agent | https.Agent

  constructor(
    url: string,
    private readonly token: string | undefined,
  ) {
    this.base = new URL(url)
    this.agent = newAgent(this.base)
  }

  /** The address requests go to now. */
  get url(): string {
    return `${this.base.origin}${this.base.pathname.replace(/\/$/, '')}`
  }

  /** Later requests go to another address of the same server (what is already running ends on the old one). */
  use(url: string): void {
    if (url === this.url) return
    const old = this.agent
    this.base = new URL(url)
    this.agent = newAgent(this.base)
    setTimeout(() => old.destroy(), 30_000).unref?.()
  }

  /** The id of the server that answers at [url] with this device's token; undefined when nothing answers there in time. */
  async probe(url: string, timeoutMs: number, signal?: AbortSignal): Promise<string | undefined> {
    const other = new ServerClient(url, this.token)
    try {
      const hello = await other.json<{serverId?: string}>('GET', '/api/v1/sync/hello', {timeoutMs, signal})
      return typeof hello.serverId === 'string' ? hello.serverId : ''
    } catch (error) {
      if (error instanceof NotSignedIn || error instanceof DeviceRemoved) throw error
      return undefined
    } finally {
      other.close()
    }
  }

  /** Sends a request; 401 throws NotSignedIn and 410 throws DeviceRemoved, other statuses are the caller's to read. */
  request(method: string, path: string, requested: ServerRequestOptions = {}): Promise<ClientResponse> {
    const {method: verb, path: p, options} = pullAsPost(method, path, requested)
    const refused = transportProblem(this.url)
    if (refused) return Promise.reject(new Error(refused))
    return new Promise((resolve, reject) => {
      const headers: Record<string, string | number> = {...options.headers}
      if (this.token) headers.authorization = `Bearer ${this.token}`
      let payload: Buffer | undefined
      if (options.json !== undefined) {
        payload = Buffer.from(JSON.stringify(options.json), 'utf8')
        headers['content-type'] = 'application/json'
      } else if (typeof options.body === 'string') payload = Buffer.from(options.body, 'utf8')
      else if (Buffer.isBuffer(options.body)) payload = options.body
      if (payload) headers['content-length'] = payload.length
      else if (options.body && options.contentLength !== undefined) headers['content-length'] = options.contentLength
      const lib = this.base.protocol === 'https:' ? https : http
      const req = lib.request({agent: this.agent, host: this.base.hostname, port: this.base.port || undefined, method: verb, maxHeaderSize: 256 * 1024, path: this.base.pathname.replace(/\/$/, '') + serverPath(p), headers, signal: options.signal, timeout: options.timeoutMs ?? 30_000})
      req.on('timeout', () => req.destroy(new Error('The server stopped answering.')))
      req.on('error', reject)
      req.on('response', (res) => {
        const status = res.statusCode ?? 0
        if (status === 401 || status === 410) {
          res.resume()
          return reject(status === 410 ? new DeviceRemoved() : new NotSignedIn())
        }
        resolve({status, headers: res.headers, res})
      })
      if (payload) req.end(payload)
      else if (options.body && typeof options.body !== 'string') {
        ;(options.body as Readable).on('error', (error) => req.destroy(error))
        ;(options.body as Readable).pipe(req)
      } else req.end()
    })
  }

  /** A request whose answer is JSON; a status of 400 or more throws PeerHttpError with the server's words. */
  async json<T = Record<string, unknown>>(method: string, p: string, options: {json?: unknown; timeoutMs?: number; signal?: AbortSignal} = {}): Promise<T> {
    const response = await this.request(method, p, options)
    const bytes = await collect(response.res, 4 * 1024 * 1024)
    let body: Record<string, unknown> = {}
    try {
      body = bytes.length ? JSON.parse(bytes.toString('utf8')) : {}
    } catch {
      body = {}
    }
    if (response.status >= 400) throw new PeerHttpError(response.status, String(body.error ?? 'error'), String(body.message ?? body.error ?? `The server answered ${response.status}.`), body)
    return body as T
  }

  /** The WebSocket of change notices; [onClose] runs when it ends for any reason. */
  events(onMessage: (value: unknown) => void, onClose: () => void): WebSocket {
    if (transportProblem(this.url)) throw new Error(HTTPS_NEEDED)
    const url = new URL(`${this.base.pathname.replace(/\/$/, '')}/api/v1/sync/events`, this.base)
    url.protocol = this.base.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(url, {headers: this.token ? {authorization: `Bearer ${this.token}`} : {}, perMessageDeflate: false, maxPayload: 256 * 1024, handshakeTimeout: 10_000})
    ws.on('message', (data) => {
      try {
        onMessage(JSON.parse(data.toString()))
      } catch {
        // a message that is not JSON is ignored
      }
    })
    ws.on('close', onClose)
    ws.on('error', () => undefined)
    ws.on('unexpected-response', (_req, res) => (res.resume(), onClose()))
    return ws
  }

  close(): void {
    this.agent.destroy()
  }

  /** The sync code of net/ takes a PeerClient; this has the part of it that code uses. */
  asPeer(): PeerClient {
    return this as unknown as PeerClient
  }
}

/** Enrolls this device with a name and password (no token yet): the one request that is not bearer. */
export async function enrollDevice(url: string, input: {name: string; platform: string; person: string; password: string}, timeoutMs = 15_000): Promise<{deviceId: string; token: string; personId: string; libraryId: string; serverId: string}> {
  const client = new ServerClient(url, undefined)
  try {
    const response = await client.request('POST', '/api/v1/devices', {json: input, timeoutMs}).catch((error) => {
      if (error instanceof NotSignedIn) throw new PeerHttpError(401, 'password', 'The name or password is not right.') // 401 here means a wrong password
      throw error
    })
    const bytes = await collect(response.res, 1024 * 1024)
    let body: Record<string, unknown> = {}
    try {
      body = JSON.parse(bytes.toString('utf8'))
    } catch {
      // a page that is not JSON: not a Keepfin Server
    }
    if (response.status >= 400 || typeof body.token !== 'string') throw new PeerHttpError(response.status, 'enroll', String(body.error ?? 'This address did not answer like a Keepfin Server.'))
    return body as {deviceId: string; token: string; personId: string; libraryId: string; serverId: string}
  } finally {
    client.close()
  }
}
