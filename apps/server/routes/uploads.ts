import {authorize} from '../permissions.js'
import {parseRange, type Uploads} from '../uploads.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/uploads'
const ID = /^[0-9a-f-]{36}$/

/** Resumable "Add files": create, send chunks, ask where it stands, cancel. Returns true when it handled the request. */
export async function uploadRoutes(ctx: RouteContext, deps: {uploads?: Uploads}): Promise<boolean> {
  if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
  const {uploads} = deps
  if (!uploads) throw new HttpError(404, 'Not found.')
  const person = ctx.auth.person
  if (!authorize(person, 'libraryImport')) throw new HttpError(403, 'You do not have permission for this.')
  const caller = {personId: person.id, role: person.role}

  if (ctx.pathname === BASE) {
    if (ctx.method !== 'POST') throw new HttpError(405, 'Not allowed.')
    const body = await ctx.readJson()
    return ctx.json(200, await uploads.create(caller, body)), true
  }

  const id = ctx.pathname.slice(BASE.length + 1)
  if (!ID.test(id)) throw new HttpError(404, 'Not found.')
  if (ctx.method === 'HEAD') return ctx.json(200, {}, {'Upload-Offset': String(uploads.offset(person.id, id))}), true
  if (ctx.method === 'DELETE') return uploads.cancel(person.id, id), ctx.json(200, {ok: true}), true
  if (ctx.method !== 'PUT') throw new HttpError(405, 'Not allowed.')

  const range = parseRange(ctx.req.headers['content-range'])
  if (!range) throw new HttpError(400, 'The Content-Range header is not valid.')
  let outcome
  try {
    outcome = await uploads.append(caller, id, range, ctx.req)
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'The upload was interrupted.')
  }
  if ('conflict' in outcome) return ctx.json(409, {error: 'The upload is at a different place.', offset: outcome.conflict}, {'Upload-Offset': String(outcome.conflict)}), true
  if ('done' in outcome) return ctx.json(200, {done: true, ...outcome.done}, {'Upload-Offset': String(range.total)}), true
  return ctx.json(200, {offset: outcome.offset}, {'Upload-Offset': String(outcome.offset)}), true
}
