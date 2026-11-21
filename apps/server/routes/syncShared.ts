// Spaces other people share with the person, for an app (SERVER-MODE-SPEC 4.3.1). What is visible comes from the library's own rule.
//   GET /api/v1/sync/shared                      the spaces, with a version (If-None-Match: <version> answers 304)
//   GET /api/v1/sync/shared/<spaceId>/items      a page of its items, ordered by id
//   GET /api/v1/sync/shared/art/<itemId>         one cover
import type {HostShared} from '../../../packages/engine/library/hostShared.js'
import {contentTypeOf} from '../../../packages/engine/library/protocol.js'
import {HttpError, type RouteContext} from './context.js'
import {sendFile} from './syncFiles.js'

const BASE = '/api/v1/sync/shared'
const DEFAULT_PAGE = 500
const MAX_PAGE = 2000

/** The handler for `/api/v1/sync/shared*`; true when it answered. Only called for bearer requests. */
export function createSharedRoutes(shared: HostShared | undefined, maxRange: number): (ctx: RouteContext) => Promise<boolean> {
  return async (ctx) => {
    if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
    if (ctx.method !== 'GET' && ctx.method !== 'HEAD') throw new HttpError(405, 'Not allowed.')
    if (!shared) throw new HttpError(404, 'Not found.')
    const caller = {personId: ctx.auth.person.id, role: ctx.auth.person.role}
    const who = ctx.auth.person.name
    const gone = (what: string): never => {
      ctx.log.warn('library', `shared: ${who} asked for ${what} that is not shared with them`)
      throw new HttpError(404, 'This is not shared with you.')
    }

    if (ctx.pathname === BASE) {
      const {version, spaces} = await shared.spaces(caller)
      const sent = (ctx.req.headers['if-none-match'] ?? '').toString().trim().replace(/^W\//, '').replace(/^"|"$/g, '')
      if (sent === version) return ctx.res.writeHead(304, {etag: `"${version}"`, 'cache-control': 'no-store'}), ctx.res.end(), true
      return ctx.json(200, {version, spaces}, {etag: `"${version}"`, 'cache-control': 'no-store'}), true
    }

    const parts = ctx.pathname.slice(BASE.length + 1).split('/')
    const decode = (text: string) => {
      try {
        return decodeURIComponent(text)
      } catch {
        throw new HttpError(400, 'The id is not valid.')
      }
    }

    if (parts.length === 2 && parts[1] === 'items') {
      const query = new URL(ctx.req.url ?? '/', 'http://local').searchParams
      const asked = Number(query.get('limit') ?? DEFAULT_PAGE)
      const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_PAGE) : DEFAULT_PAGE
      const page = await shared.items(caller, decode(parts[0]), query.get('after') || undefined, limit)
      if (!page) return gone('a space'), true
      return ctx.json(200, page, {'cache-control': 'no-store'}), true
    }

    if (parts.length === 2 && parts[0] === 'art') {
      const file = await shared.art(caller, decode(parts[1]))
      if (!file) return gone('a cover'), true
      return await sendFile(ctx.req, ctx.res, file, `"art:${parts[1]}"`, maxRange, contentTypeOf(file)), true
    }
    throw new HttpError(404, 'Not found.')
  }
}

/** Tells one socket `{t:'shared', version}` now and whenever what the caller may see of shared spaces changes (checked every 2 s). Returns how to stop. */
export function watchShared(shared: HostShared | undefined, caller: {personId: string; role: 'owner' | 'person'}, send: (text: string) => void, everyMs = 2000): () => void {
  if (!shared) return () => undefined
  let last: string | undefined
  let busy = false
  const look = async () => {
    if (busy) return
    busy = true
    try {
      const {version} = await shared.spaces(caller)
      if (version !== last) {
        last = version
        send(JSON.stringify({t: 'shared', version}))
      }
    } catch {
      // the next look tries again
    } finally {
      busy = false
    }
  }
  void look()
  const timer = setInterval(() => void look(), everyMs)
  timer.unref?.()
  return () => clearInterval(timer)
}