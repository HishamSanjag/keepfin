import type {Backups} from '../backups.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/server/backups'

export async function backupRoutes(ctx: RouteContext, backups: Backups): Promise<boolean> {
  if (ctx.pathname !== BASE && !ctx.pathname.startsWith(BASE + '/')) return false
  try {
    if (ctx.auth.person.role !== 'owner') throw new HttpError(403, 'You do not have permission for this.')
    if (ctx.pathname === BASE && ctx.method === 'GET') return ctx.json(200, {backups: await backups.list()}), true
    if (ctx.pathname === BASE && ctx.method === 'POST') return ctx.json(201, {backup: await backups.add(await ctx.readJson())}), true
    const parts = ctx.pathname.slice(BASE.length + 1).split('/')
    if (parts.length === 1 && ctx.method === 'DELETE') return await backups.remove(parts[0]), ctx.json(200, {ok: true}), true
    if (parts.length === 2 && parts[1] === 'run' && ctx.method === 'POST') return ctx.json(200, {backup: await backups.run(parts[0], new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('confirmHeld') === 'true')}), true
    throw new HttpError(404, 'Not found.')
  } catch (error) {
    ctx.log.error('server', `backups: ${error instanceof Error ? error.message : String(error)}`)
    if (error instanceof HttpError) throw error
    throw new HttpError(400, error instanceof Error ? error.message : 'The backup could not be completed.')
  }
}
