import {HttpError, type RouteContext} from './context.js'
import type {PlaybackStore} from '../stream/settings.js'

/** The owner's conversion limits (Settings › Library & playback). Returns true when it handled the request. */
export async function playbackRoutes(ctx: RouteContext, deps: {playback?: PlaybackStore}): Promise<boolean> {
  if (ctx.pathname !== '/api/v1/playback') return false
  if (ctx.method !== 'GET' && ctx.method !== 'PATCH') throw new HttpError(405, 'Not allowed.')
  if (!deps.playback) throw new HttpError(404, 'Not found.')
  if (ctx.auth.person.role !== 'owner') throw new HttpError(403, 'Only an owner can change this.')
  if (ctx.method === 'PATCH') {
    try {
      deps.playback.set(await ctx.readJson())
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(400, error instanceof Error ? error.message : 'The settings could not be saved.')
    }
  }
  return ctx.json(200, deps.playback.get()), true
}
