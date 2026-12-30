import http from 'node:http'
import {createReadStream, readFileSync, statSync} from 'node:fs'
import path from 'node:path'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import type {Duplex} from 'node:stream'
import {WebSocket, WebSocketServer} from 'ws'
import {createHash, timingSafeEqual} from 'node:crypto'
import {AccountError, type Accounts, type PublicPerson} from './accounts.js'
import {Limiter} from './limiter.js'
import {checkBrowserRequest} from './request-rules.js'
import {authorize} from './permissions.js'
import {BROWSER_LIFETIME_MS, clearCookie, readCookie, sessionCookie, type Sessions} from './sessions.js'
import {Throttle} from './throttle.js'
import {errorText, quietLogger, safeLink, type Logger} from './log.js'
import {authScript, setupPage, signinPage} from './pages.js'
import {BODY_LIMIT, HttpError, type RouteContext} from './routes/context.js'
import {peopleRoutes} from './routes/people.js'
import {photoRoutes} from './routes/photos.js'
import {Backups} from './backups.js'
import {backupRoutes} from './routes/backups.js'
import {storageRoutes} from './routes/storage.js'
import {Photos} from './photos.js'
import {prefsRoutes, type PrefsDeps} from './routes/prefs.js'
import {playbackRoutes} from './routes/playback.js'
import {signInRoutes} from './routes/signins.js'
import type {SignInPolicy} from './signin-policy.js'
import type {PlaybackStore} from './stream/settings.js'
import {uploadRoutes} from './routes/uploads.js'
import type {Uploads} from './uploads.js'
import type {Primary} from './primary.js'
import type {Devices} from './devices.js'
import {enrollDevice} from './routes/devices.js'
import {createSyncRoutes, watchLibrary, type SyncDeps} from './routes/sync.js'
import {createHistoryRoutes} from './routes/syncHistory.js'
import {createJobRoutes} from './routes/syncJobs.js'
import {HistoryBook} from '../../packages/engine/server/serverHistory.js'
import {createSharedRoutes, watchShared} from './routes/syncShared.js'
import {DEFAULT_LIMITS} from '../../packages/engine/net/limits.js'

export type HostLike = {
  handle(request: {op: string} & Record<string, unknown>, caller: {personId: string; role: 'owner' | 'person'}): Promise<unknown>
  media(request: {url: string; method: string; headers: {get(name: string): string | null}}, caller?: {personId: string; role: 'owner' | 'person'}): Promise<Response>
  mediaName(kind: string, id: string): Promise<string | undefined>
  importCookiesFile(file: string, caller?: {personId: string; role: 'owner' | 'person'}): Promise<unknown>
  /** The server's sign-ins are used differently now. */
  signInsChanged?(): void
  /** Told before a removed person's folder is deleted, so open stores stop writing to it. */
  forgetPerson?(personId: string): Promise<void>
  /** The value as the caller may see it; undefined means send them nothing. Absent: everyone sees the same. */
  personalize?(value: unknown, caller: {personId: string; role: 'owner' | 'person'}): unknown
  /** A person's own library: their first spaces, what they hold, and taking it away or handing it on when they are removed. */
  welcome?(personId: string): Promise<void>
  libraryUsage?(): Record<string, {items: number; bytes: number}>
  removeLibrary?(personId: string, choice: 'delete' | 'move', to: string): Promise<{spaces: number; items: number}>
}

export type ServerOptions = {
  host: HostLike
  accounts: Accounts
  sessions: Sessions
  /** The first owner is recorded here when setup creates them. */
  primary?: Primary
  /** Each person's own stored data, deleted with the person. */
  people?: {remove(personId: string): void} & PrefsDeps['people']
  throttle?: Throttle
  /** The owner's conversion limits. */
  playback?: PlaybackStore
  /** Whether members may use the server's site sign-ins. */
  signInPolicy?: SignInPolicy
  /** Resumable uploads into the library (Add files in the browser). */
  uploads?: Uploads
  /** Apps that sync with this server (bearer tokens) and what their sync routes read from the libraries. */
  devices?: Devices
  sync?: Omit<SyncDeps, 'devices'>
  /** The queue as a person: downloads an app asks for run here (routes/syncJobs.ts). */
  jobs?: import('../../packages/engine/server/hostJobs.js').HostJobs
  /** Tests replace the link check of those requests. */
  checkJobUrl?: (url: string) => Promise<string>
  /** The server's data folder (`<config>/server`); private cookie-import files go in its `tmp` folder. */
  dataDir: string
  /** The built renderer (build/web). */
  webRoot: string
  /** Proxy addresses whose X-Forwarded-For, -Proto and -Host headers are believed. */
  trustProxy?: string[]
  version: string
  /** The media folder; spaces a browser sets must live inside it. */
  mediaRoot?: string
  /** The code shown in the server's log that the first-run setup asks for. */
  setupCode?: string
  logger?: Logger
}

const CSP =
  "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}
const MEDIA_KIND = /^[a-z]{1,16}$/
const MAX_SOCKETS_PER_SESSION = 8
const digest = (text: string) => createHash('sha256').update(text).digest()
// the base keeps the page's relative files loading from any address of the page (/settings/account and so on)
const SERVER_META = '<meta name="keepfin-server" content="1" />\n    <base href="/" />'

export function createServer(options: ServerOptions): {server: http.Server; push(event: unknown, to?: string): void; close(): Promise<void>} {
  const {host, accounts, sessions, webRoot, version} = options
  const throttle = options.throttle ?? new Throttle()
  const trusted = new Set(options.trustProxy ?? [])
  const log = options.logger ?? quietLogger
  const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000))
  const root = path.resolve(webRoot)
  const sockets = new Map<WebSocket, string>() // socket -> session token
  const wss = new WebSocketServer({noServer: true, maxPayload: 1024})
  const verifies = new Limiter(4, 32)
  const backups = new Backups({dataDir: options.dataDir, mediaRoot: options.mediaRoot, source: options.sync?.source, accounts, log})
  const photos = new Photos(path.join(options.dataDir, 'photos'))
  const withPhoto = <T extends {id: string}>(person: T): T & {photo?: number} => {
    const photo = photos.version(person.id)
    return photo === undefined ? person : {...person, photo}
  }
  let indexHtml: {mtime: number; text: string} | undefined

  const socketAddress = (req: http.IncomingMessage) => (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
  const viaProxy = (req: http.IncomingMessage) => trusted.has(socketAddress(req)) || trusted.has(req.socket.remoteAddress ?? '')
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

  function clientAddress(req: http.IncomingMessage): string {
    const direct = socketAddress(req)
    if (!viaProxy(req)) return direct
    // the right-most entry that is not one of our proxies is the address the first proxy saw
    const chain = (first(req.headers['x-forwarded-for']) ?? '').split(',').map((s) => s.trim().replace(/^::ffff:/, '')).filter(Boolean)
    return [...chain].reverse().find((address) => !trusted.has(address)) ?? chain[0] ?? direct
  }

  function isSecure(req: http.IncomingMessage): boolean {
    if ((req.socket as {encrypted?: boolean}).encrypted) return true
    return viaProxy(req) && first(req.headers['x-forwarded-proto'])?.split(',')[0]?.trim().toLowerCase() === 'https'
  }

  function ownHost(req: http.IncomingMessage): string | undefined {
    const forwarded = viaProxy(req) ? first(req.headers['x-forwarded-host'])?.split(',')[0]?.trim() : undefined
    return (forwarded || req.headers.host)?.toLowerCase()
  }

  function sameOrigin(req: http.IncomingMessage): boolean {
    const origin = first(req.headers.origin)
    if (!origin) return false
    try {
      return new URL(origin).host.toLowerCase() === ownHost(req)
    } catch {
      return false
    }
  }

  function authenticate(req: http.IncomingMessage): {person: PublicPerson; sessionId: string; token: string} | undefined {
    const token = readCookie(first(req.headers.cookie))
    if (!token) return undefined
    const found = sessions.lookup(token)
    if (!found) return undefined
    const person = accounts.get(found.personId)
    return person ? {person, sessionId: found.id, token} : undefined
  }

  const syncRoutes = options.devices && options.sync ? createSyncRoutes({devices: options.devices, ...options.sync}) : undefined
  const sharedRoutes = createSharedRoutes(options.sync?.shared, {...DEFAULT_LIMITS, ...options.sync?.limitOverrides}.maxRangeBytes)
  const history = new HistoryBook(path.join(options.dataDir, 'history'))
  const jobRoutes = options.jobs ? createJobRoutes({jobs: options.jobs, dir: options.dataDir, checkUrl: options.checkJobUrl, history, deviceName: (id) => options.devices?.get(id)?.name, log}) : undefined
  const historyRoutes = createHistoryRoutes({history, device: (id) => options.devices?.get(id), log})
  const deviceSockets = new Map<string, Set<WebSocket>>()
  options.devices?.onRevoked((device) => {
    for (const ws of deviceSockets.get(device.id) ?? []) ws.close(4410, 'removed')
    deviceSockets.delete(device.id)
  })

  const bearerOf = (req: http.IncomingMessage) => /^Bearer ([\w-]{1,128})$/.exec(first(req.headers.authorization) ?? '')?.[1]

  /** Who a bearer token is: 401 for an unknown one, 410 for a removed device or person (the app then forgets this server). */
  function bearerAuth(req: http.IncomingMessage, token: string): {person: PublicPerson; sessionId: string; token: string} {
    const key = `bearer:${clientAddress(req)}`
    const found = options.devices?.lookup(token)
    if (!found) {
      // only unknown tokens wait: one signed-out app must not lock out the others behind the same address
      if (throttle.retryAfterMs(key) > 0) throw new HttpError(429, 'Too many attempts. Try again later.')
      throttle.fail(key)
      log.warn('auth', `unknown device token from ${clientAddress(req)}`)
      throw new HttpError(401, 'This device is not known here.')
    }
    const person = accounts.get(found.device.personId)
    if (found.state === 'revoked' || !person) {
      if (!person && options.devices!.revokePerson(found.device.personId)) log.info('auth', `devices of a removed person were revoked`)
      throw new HttpError(410, 'This device was removed.')
    }
    return {person, sessionId: found.device.id, token}
  }

  async function bearerApi(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, token: string) {
    const auth = bearerAuth(req, token)
    const ctx: RouteContext = {req, res, auth, pathname, method: req.method ?? 'GET', json: (status, value, extra) => json(res, status, value, extra), readJson: () => readBody(req), readText: () => readText(req), clientAddress: () => clientAddress(req), secure: () => isSecure(req), log}
    if (jobRoutes && (await jobRoutes(ctx))) return
    if (await historyRoutes(ctx)) return
    // the person's own photo for the app's account button (read only; the photo is changed in the browser)
    if ((ctx.method === 'GET' || ctx.method === 'HEAD') && pathname === '/api/v1/me/photo') return void (await photoRoutes({...ctx, pathname: `/api/v1/people/${encodeURIComponent(auth.person.id)}/photo`}, {accounts, photos}))
    // the backups on the server that hold this person's library, for the device's Where list
    if (ctx.method === 'GET' && pathname === '/api/v1/me/backups') return void ctx.json(200, {backups: await backups.covering(auth.person.id)})
    if (ctx.method === 'POST' && pathname === '/api/v1/request') return runRequest(req, res, auth.person)
    if (await sharedRoutes(ctx)) return
    if (syncRoutes && (await syncRoutes(ctx))) return
    throw new HttpError(404, 'Not found.')
  }

  /** POST /api/v1/devices: a signed-in browser, or a name and password (throttled like sign-in). */
  async function enroll(req: http.IncomingMessage, res: http.ServerResponse) {
    const body = await readBody(req)
    const address = clientAddress(req)
    let person: PublicPerson | undefined = authenticate(req)?.person
    if (!person) {
      // the body's `name` is the device's; the person signs in as `person` with `password`
      const name = typeof body.person === 'string' && typeof body.password === 'string' ? body.person : ''
      const keys = [`addr:${address}`, `name:${name.trim().toLowerCase()}|${address}`]
      const wait = Math.max(...keys.map((key) => throttle.retryAfterMs(key)))
      if (wait > 0) {
        log.warn('auth', `device enrollment throttled for "${name.slice(0, 64)}" from ${address}`)
        return json(res, 429, {error: 'Too many attempts. Try again later.'}, {'Retry-After': String(Math.ceil(wait / 1000))})
      }
      for (const key of keys) throttle.fail(key)
      const known = name ? await verifies.run(() => accounts.verify(name, String(body.password))) : undefined
      if (!known) {
        log.warn('auth', `device enrollment refused for "${name.slice(0, 64)}" from ${address}: the name or password is not right`)
        return json(res, 401, {error: 'The name or password is not right.'})
      }
      throttle.forgive(keys[0])
      throttle.succeed(keys[1])
      await host.welcome?.(known.id)
      person = accounts.get(known.id)!
    }
    json(res, 200, await enrollDevice({devices: options.devices!, source: options.sync?.source}, person, body, address, log))
  }

  function secureHeaders(res: http.ServerResponse) {
    res.setHeader('Content-Security-Policy', CSP)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
  }

  function send(res: http.ServerResponse, status: number, body: string, type: string, extra: Record<string, string | string[]> = {}) {
    if (status === 204) {
      res.writeHead(204, {'Cache-Control': 'no-store', ...extra})
      return void res.end()
    }
    res.writeHead(status, {'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...extra})
    res.end(body)
  }
  const json = (res: http.ServerResponse, status: number, value: unknown, extra: Record<string, string | string[]> = {}) =>
    send(res, status, JSON.stringify(value), 'application/json; charset=utf-8', extra)
  const redirect = (res: http.ServerResponse, to: string) => send(res, 303, '', 'text/plain', {Location: to})

  async function readRaw(req: http.IncomingMessage, limit = BODY_LIMIT): Promise<Buffer> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > limit) throw new HttpError(413, 'The request is too large.')
      chunks.push(chunk as Buffer)
    }
    return Buffer.concat(chunks)
  }

  async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    const type = first(req.headers['content-type']) ?? ''
    if (!/^application\/json\b/i.test(type)) throw new HttpError(415, 'The request must be JSON.')
    try {
      const value = JSON.parse((await readRaw(req)).toString('utf8'))
      if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
    } catch (error) {
      if (error instanceof HttpError) throw error
    }
    throw new HttpError(400, 'The request is not valid JSON.')
  }

  async function readText(req: http.IncomingMessage): Promise<string> {
    const type = first(req.headers['content-type']) ?? ''
    if (!/^text\/plain\b/i.test(type)) throw new HttpError(415, 'The request must be plain text.')
    return (await readRaw(req)).toString('utf8')
  }

  /** `remember: false` gives a cookie that ends with the browser; the server-side lifetime is the same. */
  function startSession(req: http.IncomingMessage, res: http.ServerResponse, personId: string, person: PublicPerson, remember = true) {
    const label = (first(req.headers['user-agent']) ?? 'Browser').slice(0, 80)
    const token = sessions.create(personId, {kind: 'browser', label, address: clientAddress(req)})
    const cookie = sessionCookie(token, {secure: isSecure(req), maxAgeSeconds: remember ? BROWSER_LIFETIME_MS / 1000 : undefined})
    json(res, 200, {person: withPhoto(person)}, {'Set-Cookie': cookie})
  }

  /** What a person asked for that is worth a line: links without their queries, settings by key only. */
  function logRequest(request: {op: string} & Record<string, unknown>, person: PublicPerson) {
    const link = typeof request.url === 'string' ? safeLink(request.url) : ''
    if (request.op === 'inspect') log.info('download', `preview asked for ${link} by ${person.name}`)
    else if (request.op === 'startDiscovery') log.info('download', `collection asked for ${link} by ${person.name}`)
    else if (request.op === 'libraryScan') log.info('library', `scan asked by ${person.name}`)
    else if (request.op === 'updateSettings' && request.settings && typeof request.settings === 'object') {
      const {library, ...rest} = request.settings as Record<string, unknown>
      const keys = [...Object.keys(rest), ...Object.keys((library as object | undefined) ?? {}).map((key) => `library.${key}`)]
      log.info('server', `settings changed by ${person.name}: ${keys.join(', ') || 'nothing'}`)
    }
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
    const method = req.method ?? 'GET'
    if (method === 'GET' && pathname === '/api/v1/hello') {
      return json(res, 200, {product: 'Keepfin Server', version, api: 1, setup: accounts.needsSetup()})
    }
    const bearer = bearerOf(req)
    if (bearer) return bearerApi(req, res, pathname, bearer)
    // no cookie, no forgery: enrolling with a name and password is the one request a page may not have sent
    const enrolling = method === 'POST' && pathname === '/api/v1/devices' && !!options.devices
    if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(req) && !(enrolling && !readCookie(first(req.headers.cookie)))) throw new HttpError(403, 'This request did not come from this page.')

    if (method === 'POST' && pathname === '/api/v1/setup') {
      if (!accounts.needsSetup()) throw new HttpError(409, 'Keepfin Server is already set up.')
      const body = await readBody(req)
      const key = `setup:${clientAddress(req)}`
      const wait = throttle.retryAfterMs(key)
      if (wait > 0) return json(res, 429, {error: 'Too many attempts. Try again later.'}, {'Retry-After': String(Math.ceil(wait / 1000))})
      const code = typeof body.code === 'string' ? body.code.trim() : ''
      if (!options.setupCode || !timingSafeEqual(digest(code), digest(options.setupCode))) {
        throttle.fail(key)
        log.warn('auth', `setup refused from ${clientAddress(req)}: the setup code is not right`)
        throw new HttpError(403, 'The setup code is not right.')
      }
      throttle.succeed(key)
      const owner = await accounts.createOwner(String(body.name ?? ''), String(body.password ?? ''))
      options.primary?.record(owner.id)
      log.info('people', `setup done: owner "${owner.name}" created from ${clientAddress(req)}`)
      const {passwordHash: _hash, ...person} = owner
      return startSession(req, res, owner.id, person)
    }
    if (method === 'POST' && pathname === '/api/v1/signin') {
      const body = await readBody(req)
      const name = typeof body.name === 'string' ? body.name : ''
      const password = typeof body.password === 'string' ? body.password : ''
      const address = clientAddress(req)
      const keys = [`addr:${address}`, `name:${name.trim().toLowerCase()}|${address}`]
      const wait = Math.max(...keys.map((key) => throttle.retryAfterMs(key)))
      if (wait > 0) {
        log.warn('auth', `sign-in throttled for "${name.slice(0, 64)}" from ${address}: blocked for ${minutes(wait)} min`)
        return json(res, 429, {error: 'Too many attempts. Try again later.'}, {'Retry-After': String(Math.ceil(wait / 1000))})
      }
      // The attempt counts before the slow check, so a burst of parallel tries cannot get past the cap; a right answer takes it back.
      for (const key of keys) throttle.fail(key)
      const person = await verifies.run(() => accounts.verify(name, password))
      if (!person) {
        const blocked = Math.max(...keys.map((key) => throttle.retryAfterMs(key)))
        log.info('auth', `sign-in failed for "${name.slice(0, 64)}" from ${address}${blocked > 0 ? `; blocked for ${minutes(blocked)} min` : ''}`)
        return json(res, 401, {error: 'The name or password is not right.'})
      }
      log.info('auth', `sign-in ok: "${person.name}" from ${address}`)
      throttle.forgive(keys[0])
      throttle.succeed(keys[1])
      // a person's own spaces exist from their first sign-in
      await host.welcome?.(person.id)
      return startSession(req, res, person.id, accounts.get(person.id)!, body.remember !== false)
    }

    if (enrolling) return enroll(req, res)
    const auth = authenticate(req)
    if (method === 'POST' && pathname === '/api/v1/signout') {
      if (auth) {
        sessions.revoke(auth.sessionId)
        log.info('auth', `sign-out: "${auth.person.name}" from ${clientAddress(req)}`)
      }
      return json(res, 200, {ok: true}, {'Set-Cookie': clearCookie(isSecure(req))})
    }
    if (!auth) throw new HttpError(401, 'Sign in first.')
    if (method === 'GET' && pathname === '/api/v1/me') return json(res, 200, {person: withPhoto(auth.person)})
    if (pathname !== '/api/v1/request') {
      const ctx: RouteContext = {
        req,
        res,
        auth,
        pathname,
        method,
        json: (status, value, extra) => json(res, status, value, extra),
        readJson: () => readBody(req),
        readText: () => readText(req),
        clientAddress: () => clientAddress(req),
        secure: () => isSecure(req),
        log,
      }
      if (await photoRoutes(ctx, {accounts, photos})) return
      if (await backupRoutes(ctx, backups)) return
      if (await storageRoutes(ctx, {mediaRoot: options.mediaRoot, configDir: path.dirname(options.dataDir)})) return
      if (await peopleRoutes(ctx, {accounts, sessions, devices: options.devices, throttle, photos, people: options.people, forgetPerson: (id) => host.forgetPerson?.(id) ?? Promise.resolve(), primary: options.primary, library: host.libraryUsage && host.welcome && host.removeLibrary ? {usage: () => host.libraryUsage!(), welcome: (id) => host.welcome!(id), remove: (id, choice, to) => host.removeLibrary!(id, choice, to)} : undefined})) return
      if (await signInRoutes(ctx, {dataDir: options.dataDir, importCookiesFile: (file, caller) => host.importCookiesFile(file, caller), policyChanged: () => host.signInsChanged?.(), policy: options.signInPolicy})) return
      if (await prefsRoutes(ctx, {people: options.people})) return
      if (await playbackRoutes(ctx, {playback: options.playback})) return
      if (await uploadRoutes(ctx, {uploads: options.uploads})) return
    }
    if (method === 'POST' && pathname === '/api/v1/request') return runRequest(req, res, auth.person)
    throw new HttpError(404, 'Not found.')
  }

  /** One request from a signed-in person (a browser) or from the person's app (a bearer token): the same checks and the same host. */
  async function runRequest(req: http.IncomingMessage, res: http.ServerResponse, person: PublicPerson) {
    const body = await readBody(req)
    const request = body.request as ({op?: unknown} & Record<string, unknown>) | undefined
    if (!request || typeof request !== 'object' || typeof request.op !== 'string') throw new HttpError(400, 'The request is not valid.')
    checkBrowserRequest(request as {op: string} & Record<string, unknown>, options.mediaRoot)
    // Neither means anything on a server (no window, no earlier install), so every signed-in person gets the same quiet answer.
    if (request.op === 'windowScale' || request.op === 'systemAccent' || request.op === 'startOverResult') return json(res, 200, {result: null})
    if (!authorize(person, request.op)) throw new HttpError(403, 'You do not have permission for this.')
    logRequest(request as {op: string} & Record<string, unknown>, person)
    try {
      const result = await host.handle(request as {op: string}, {personId: person.id, role: person.role})
      return json(res, 200, {result: result ?? null})
    } catch (error) {
      return json(res, 400, {error: error instanceof Error ? error.message : String(error)})
    }
  }
  async function media(req: http.IncomingMessage, res: http.ServerResponse, pathname: string, search: string) {
    const auth = authenticate(req)
    if (!auth) throw new HttpError(401, 'Sign in first.')
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Not allowed.')
    const rest = pathname.slice('/media/v1/'.length)
    const slash = rest.indexOf('/')
    const kind = slash < 0 ? rest : rest.slice(0, slash)
    if (!MEDIA_KIND.test(kind) || slash < 0 || slash === rest.length - 1) throw new HttpError(404, 'Not found.')
    const response = await host.media({
      url: `keepfin-media://${kind}/${rest.slice(slash + 1)}${search}`,
      method,
      headers: {get: (name: string) => first(req.headers[name.toLowerCase()]) ?? null},
    }, {personId: auth.person.id, role: auth.person.role})
    const headers: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      const name = key.toLowerCase()
      // The desktop protocol allows other origins; a server page is same-origin only.
      if (name === 'access-control-allow-origin' || name === 'cross-origin-resource-policy') return
      if (name !== 'content-length' || response.status !== 204) headers[key] = value
    })
    if (new URLSearchParams(search).get('download') === '1' && (response.status === 200 || response.status === 206)) {
      const name = await host.mediaName(kind, rest.slice(slash + 1).split('/')[0]).catch(() => undefined)
      if (name) {
        const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
        headers['content-disposition'] = `attachment; filename*=UTF-8''${encoded}`
      }
    }
    res.writeHead(response.status, headers)
    if (!response.body || method === 'HEAD') return void res.end()
    try {
      await pipeline(Readable.fromWeb(response.body as never), res)
    } catch {
      res.destroy()
    }
  }

  function indexPage(file: string): string {
    const mtime = statSync(file).mtimeMs
    if (!indexHtml || indexHtml.mtime !== mtime) {
      const text = readFileSync(file, 'utf8')
        // The server sends its own policy as a header; the page's own tag is for the desktop app.
        .replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i, '')
        .replace(/<head>/i, `<head>\n    ${SERVER_META}`)
      indexHtml = {mtime, text}
    }
    return indexHtml.text
  }

  function staticFile(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Not allowed.')
    let decoded: string
    try {
      decoded = decodeURIComponent(pathname)
    } catch {
      throw new HttpError(400, 'Bad path.')
    }
    if (decoded.includes('\0')) throw new HttpError(400, 'Bad path.')
    const wantsIndex = decoded === '/' || (path.extname(decoded) === '' && !decoded.startsWith('/assets/'))
    if (wantsIndex && !authenticate(req)) return redirect(res, accounts.needsSetup() ? '/setup' : '/signin')
    const target = wantsIndex ? path.join(root, 'index.html') : path.resolve(root, `.${decoded}`)
    if (target !== root && !target.startsWith(root + path.sep)) throw new HttpError(404, 'Not found.')
    let stat
    try {
      stat = statSync(target)
    } catch {
      throw new HttpError(404, 'Not found.')
    }
    if (!stat.isFile()) throw new HttpError(404, 'Not found.')
    const ext = path.extname(target).toLowerCase()
    const type = TYPES[ext] ?? 'application/octet-stream'
    if (wantsIndex) {
      const body = indexPage(target)
      res.writeHead(200, {'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache'})
      return void res.end(method === 'HEAD' ? undefined : body)
    }
    const hashed = decoded.startsWith('/assets/')
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (method === 'HEAD') return void res.end()
    const stream = createReadStream(target)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://local')
    const pathname = url.pathname
    const method = req.method ?? 'GET'
    if (pathname === '/healthz') return send(res, 200, 'ok', 'text/plain; charset=utf-8')
    // the old address of the backups page: they are in Settings › Storage now
    if (method === 'GET' && pathname === '/backups') return redirect(res, '/settings/storage')
    if (pathname === '/auth.js') return send(res, 200, authScript, 'text/javascript; charset=utf-8')
    if (method === 'GET' && pathname === '/signin') {
      if (authenticate(req)) return redirect(res, '/')
      return send(res, 200, signinPage(), 'text/html; charset=utf-8')
    }
    if (method === 'GET' && pathname === '/setup') {
      if (!accounts.needsSetup()) return redirect(res, authenticate(req) ? '/' : '/signin')
      return send(res, 200, setupPage(), 'text/html; charset=utf-8')
    }
    if (pathname.startsWith('/api/')) return api(req, res, pathname)
    if (pathname.startsWith('/media/v1/')) return media(req, res, pathname, url.search)
    return staticFile(req, res, pathname)
  }

  /** One line per request when it ends: refused and throttled ones as warnings, the rest only at debug level. */
  function logRequestEnd(req: http.IncomingMessage, res: http.ServerResponse, started: number) {
    const status = res.statusCode
    const warn = status === 403 || status === 429
    if (!warn && !log.enabled('debug')) return
    const pathname = (req.url ?? '/').split('?')[0]
    const who = authenticate(req)?.person.name ?? 'nobody'
    const line = `${req.method} ${pathname} ${status} ${Date.now() - started}ms ${who} from ${clientAddress(req)}`
    if (status === 429) log.warn('auth', `throttled: ${line}`)
    else if (status === 403) log.warn('auth', `refused: ${line}`)
    else log.debug('server', line)
  }

  // a long version vector in a URL from an older app must still fit (default is 16 KB)
  const server = http.createServer({maxHeaderSize: 96 * 1024}, (req, res) => {
    const started = Date.now()
    secureHeaders(res)
    res.on('close', () => logRequestEnd(req, res, started))
    route(req, res).catch((error) => {
      const status = error instanceof HttpError ? error.status : error instanceof AccountError ? 400 : 500
      if (status === 500) log.error('server', `${req.method} ${(req.url ?? '').split('?')[0]}: ${errorText(error)}`)
      if (res.headersSent) return void res.destroy()
      const message = status === 500 ? 'Something went wrong.' : error.message
      json(res, status, status === 410 ? {error: message, reason: 'removed'} : {error: message})
    })
  })

  function reject(socket: Duplex, status: number, text: string) {
    socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    socket.destroy()
  }

  /** An app's change notices: {t:'segments', library, vector} whenever its library publishes new segments. */
  async function syncSocket(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    const token = bearerOf(req)
    if (!token || !options.devices || !options.sync) throw new HttpError(401, 'Unauthorized')
    const auth = bearerAuth(req, token)
    const mine = await options.sync.source.libraryFor(auth.person.id)
    if (!mine) throw new HttpError(404, 'No library')
    wss.handleUpgrade(req, socket, head, (ws) => {
      const open = deviceSockets.get(auth.sessionId) ?? new Set<WebSocket>()
      deviceSockets.set(auth.sessionId, open)
      for (const old of [...open].slice(0, Math.max(0, open.size - 3))) old.close(1008, 'too many connections')
      open.add(ws)
      const stop = watchLibrary(mine, (text) => ws.readyState === WebSocket.OPEN && ws.send(text))
      log.info('library', `sync events opened for ${auth.person.name}`)
      const stopShared = watchShared(options.sync?.shared, {personId: auth.person.id, role: auth.person.role}, (text) => ws.readyState === WebSocket.OPEN && ws.send(text))
      const done = () => (stop(), stopShared(), open.delete(ws))
      ws.on('close', done)
      ws.on('error', done)
    })
  }

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url ?? '/', 'http://local').pathname
    if (pathname === '/api/v1/sync/events') return void syncSocket(req, socket, head).catch((error) => reject(socket, error instanceof HttpError ? error.status : 500, 'Refused'))
    if (pathname !== '/api/v1/events') return reject(socket, 404, 'Not Found')
    if (!sameOrigin(req)) return reject(socket, 403, 'Forbidden')
    const auth = authenticate(req)
    if (!auth) return reject(socket, 401, 'Unauthorized')
    wss.handleUpgrade(req, socket, head, (ws) => {
      const mine = [...sockets].filter(([, token]) => token === auth.token).map(([old]) => old)
      for (const old of mine.slice(0, Math.max(0, mine.length - (MAX_SOCKETS_PER_SESSION - 1)))) {
        sockets.delete(old)
        old.close(1008, 'too many pages')
      }
      sockets.set(ws, auth.token)
      log.debug('server', `websocket opened for ${auth.person.name} from ${clientAddress(req)}`)
      ws.on('close', () => {
        sockets.delete(ws)
        log.debug('server', `websocket closed for ${auth.person.name}`)
      })
      ws.on('error', () => sockets.delete(ws))
    })
  })

  /** To everyone, each person's own version of it (made once per person), or as it is to the sockets of one person. */
  function push(event: unknown, to?: string) {
    const own = new Map<string, string | undefined>()
    const textFor = (person: PublicPerson) => {
      const key = `${person.id}|${person.role}`
      if (!own.has(key)) {
        const mine = to || !host.personalize ? event : host.personalize(event, {personId: person.id, role: person.role})
        own.set(key, mine === undefined ? undefined : JSON.stringify(mine))
      }
      return own.get(key)
    }
    for (const [ws, token] of sockets) {
      const found = sessions.lookup(token)
      const person = found && accounts.get(found.personId)
      if (!person) {
        sockets.delete(ws)
        ws.close(1008, 'signed out')
      } else if (ws.readyState === WebSocket.OPEN && (!to || person.id === to)) {
        const text = textFor(person)
        if (text !== undefined) ws.send(text)
      }
    }
  }

  async function close() {
    await backups.close()
    for (const ws of sockets.keys()) ws.terminate()
    sockets.clear()
    for (const open of deviceSockets.values()) for (const ws of open) ws.terminate()
    deviceSockets.clear()
    wss.close()
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
  }

  return {server, push, close}
}
