// Downloads an app asks this server for (spec 3): the device protocol's "Download on..." request, answered for the device's person.
//   POST /api/v1/sync/jobs                      one request, with its request id (a repeat answers with the same job)
//   GET  /api/v1/sync/jobs/by-request/<id>      what is known of one request (also asked after a timeout, before anything is resent)
//   GET  /api/v1/sync/jobs?ids=<id>,<id>        the same for several, as {requests: {<id>: ...}}
import path from 'node:path'
import {guardUrl} from '../../../packages/engine/net/guard.js'
import {JobsHost} from '../../../packages/engine/net/jobs.js'
import type {HostJobs} from '../../../packages/engine/server/hostJobs.js'
import {authorize} from '../permissions.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/sync/jobs'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type JobRouteDeps = {
  jobs: HostJobs
  /** The server's data folder: each person's requests are kept in `<dir>/jobs/<personId>.json`. */
  dir: string
  /** Tests replace the link check (the guard resolves real names). */
  checkUrl?: (url: string) => Promise<string>
}

export function createJobRoutes(deps: JobRouteDeps): (ctx: RouteContext) => Promise<boolean> {
  const hosts = new Map<string, Promise<JobsHost>>()
  const hostOf = (personId: string) => {
    let found = hosts.get(personId)
    if (!found) {
      found = JobsHost.open({
        file: path.join(deps.dir, 'jobs', `${personId.replace(/[^\w-]/g, '_')}.json`),
        checkUrl: deps.checkUrl ?? ((url) => guardUrl(url)),
        notify: () => undefined, // apps ask for the state of their requests
        port: {
          spaces: () => deps.jobs.spaces(),
          create: (input) => deps.jobs.create(personId, input),
          view: (jobId) => deps.jobs.view(jobId),
          subscribe: (listener) => deps.jobs.subscribe(listener),
          freeBytes: () => deps.jobs.freeBytes(),
        },
      })
      hosts.set(personId, found)
    }
    return found
  }

  return async (ctx) => {
    if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
    const {person, sessionId} = ctx.auth
    const who = `${ctx.auth.person.name}`
    if (!authorize(person, 'enqueue')) {
      ctx.log.warn('download', `a device of ${who} asked for a download and may not download`)
      throw new HttpError(403, 'You do not have permission to download here.')
    }
    const host = await hostOf(person.id)

    if (ctx.method === 'POST' && ctx.pathname === BASE) {
      const answer = await host.handle({deviceId: sessionId, name: 'a device'}, await ctx.readJson())
      const body = answer.body as {error?: string; message?: string}
      if (answer.status < 300) ctx.log.info('download', `a device of ${who} asked for a download (${answer.status === 201 ? 'queued' : 'already queued'})`)
      else ctx.log.warn('download', `a device of ${who} asked for a download and it was not accepted: ${body.message ?? body.error ?? answer.status}`)
      return ctx.json(answer.status, answer.body), true
    }

    if (ctx.method === 'GET' && ctx.pathname.startsWith(`${BASE}/by-request/`)) {
      const id = ctx.pathname.slice(`${BASE}/by-request/`.length)
      if (!UUID.test(id)) throw new HttpError(400, 'The request id is not valid.')
      const found = host.statusOf(sessionId, id)
      if (!found) throw new HttpError(404, 'No such request.')
      return ctx.json(200, {requestId: id, ...found}), true
    }

    if (ctx.method === 'GET' && ctx.pathname === BASE) {
      const ids = (new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('ids') ?? '').split(',').filter((id) => UUID.test(id)).slice(0, 200)
      const requests: Record<string, unknown> = {}
      for (const id of ids) requests[id] = host.statusOf(sessionId, id) ?? null
      return ctx.json(200, {requests}), true
    }
    throw new HttpError(404, 'Not found.')
  }
}
