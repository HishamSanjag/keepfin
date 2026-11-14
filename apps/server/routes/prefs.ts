import {HttpError, type RouteContext} from './context.js'

/** What this route needs from the People registry. */
export type PrefsDeps = {
  people?: {forPerson(personId: string): {prefs: {get(): {ui: Record<string, string>}; apply(patch: {ui: unknown}): void}}}
}

/** The signed-in person's own appearance and layout choices. Returns true when it handled the request. */
export async function prefsRoutes(ctx: RouteContext, deps: PrefsDeps): Promise<boolean> {
  if (ctx.pathname !== '/api/v1/prefs') return false
  if (ctx.method !== 'GET' && ctx.method !== 'PATCH') throw new HttpError(405, 'Not allowed.')
  const prefs = deps.people?.forPerson(ctx.auth.person.id).prefs
  if (!prefs) throw new HttpError(404, 'Not found.')
  if (ctx.method === 'PATCH') {
    const body = await ctx.readJson()
    if (!body.ui || typeof body.ui !== 'object' || Array.isArray(body.ui)) throw new HttpError(400, 'The request is not valid.')
    try {
      prefs.apply({ui: body.ui})
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'The settings could not be saved.')
    }
  }
  return ctx.json(200, {ui: prefs.get().ui}), true
}
