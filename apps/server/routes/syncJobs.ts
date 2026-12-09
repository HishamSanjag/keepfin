// Downloads an app asks for (spec 3 and FILES-AND-PLACES section 7): the device protocol's "Download on..." request, answered for the device's person.
//   POST /api/v1/sync/jobs                      one request, with its request id (a repeat answers with the same job)
//   GET  /api/v1/sync/jobs/by-request/<id>      what is known of one request (also asked after a timeout, before anything is resent)
//   GET  /api/v1/sync/jobs?ids=<id>,<id>        the same for several, as {requests: {<id>: ...}}
//   POST /api/v1/sync/jobs/<id>/pause|resume|cancel|retry   act on one of this device's requests; answers {view}
//   GET  /api/v1/sync/jobs/<id>/picture         the job's picture (an image), 404 when there is none
// A finished, failed or cancelled job is written to its person's history once (routes/syncHistory.ts), with the plain log line.
import path from 'node:path'
import {guardUrl} from '../../../packages/engine/net/guard.js'
import {isTerminalJob, JobsHost} from '../../../packages/engine/net/jobs.js'
import type {HostJobs, JobAction} from '../../../packages/engine/server/hostJobs.js'
import {providerName} from '../../../packages/shared/core/providers.js'
import type {DownloadRecord} from '../../../packages/shared/devices.js'
import type {HistoryBook} from '../../../packages/engine/server/serverHistory.js'
import type {Logger} from '../log.js'
import {authorize} from '../permissions.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/sync/jobs'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTIONS: Record<string, string> = {pause: 'paused', resume: 'resumed', cancel: 'cancelled', retry: 'asked to try again'}

export type JobRouteDeps = {
  jobs: HostJobs
  /** The server's data folder: each person's requests are kept in `<dir>/jobs/<personId>.json`. */
  dir: string
  /** Tests replace the link check (the guard resolves real names). */
  checkUrl?: (url: string) => Promise<string>
  /** Where each person's history is kept; without it nothing is recorded. */
  history?: HistoryBook
  /** The name a device goes by (its enrolled name). */
  deviceName?: (sessionId: string) => string | undefined
  log?: Logger
}

export function createJobRoutes(deps: JobRouteDeps): (ctx: RouteContext) => Promise<boolean> {
  const hosts = new Map<string, Promise<JobsHost>>()
  const people = new Map<string, string>()
  const hostOf = (personId: string, personName: string) => {
    people.set(personId, personName)
    let found = hosts.get(personId)
    if (!found) {
      const opened: Promise<JobsHost> = JobsHost.open({
        file: path.join(deps.dir, 'jobs', `${personId.replace(/[^\w-]/g, '_')}.json`),
        checkUrl: deps.checkUrl ?? ((url) => guardUrl(url)),
        notify: () => undefined, // apps ask for the state of their requests
        port: {
          spaces: () => deps.jobs.spaces(),
          create: async (input) => {
            const info = await deps.jobs.create(personId, input)
            const device = (await opened).originOf(input.jobId)?.device ?? 'a device'
            const title = info?.title || input.url
            deps.log?.info('download', `${personName}'s device "${device}" asked the server to download "${title}" (${providerName(input.url, info?.provider)})`)
          },
          view: (jobId) => deps.jobs.view(jobId),
          subscribe: (listener) =>
            deps.jobs.subscribe(() => {
              listener()
              void settle(personId).catch((error) => deps.log?.error('download', `the history of ${personName} could not be updated: ${error instanceof Error ? error.message : 'unknown error'}`))
            }),
          freeBytes: () => deps.jobs.freeBytes(),
        },
      })
      found = opened
      hosts.set(personId, found)
    }
    return found
  }

  /** Writes the person's finished jobs to their history (once each: a job run again replaces its record); the log line is written once by ActivityLog. */
  async function settle(personId: string): Promise<void> {
    const host = await hosts.get(personId)
    if (!host || !deps.history) return
    const book = await deps.history.of(personId)
    for (const request of host.requests()) {
      const view = deps.jobs.view(request.jobId)
      if (!view || !isTerminalJob(view.state)) continue
      const record: DownloadRecord = {
        id: request.requestId,
        url: view.url ?? '',
        ...(view.title ? {title: view.title} : {}),
        ...(view.picture ? {picture: `job:${request.requestId}`} : {}),
        ...(view.label ? {label: view.label} : {}),
        ...(view.job?.kind ? {kind: view.job.kind} : {}),
        ...(view.totalBytes ? {size: view.totalBytes} : {}),
        state: view.state as DownloadRecord['state'],
        ...(view.error ? {error: view.error} : {}),
        where: 'server',
        ranOn: 'your server',
        startedAt: request.createdAt,
        finishedAt: view.finishedAt ?? Date.now(),
        ...(view.itemId ? {itemId: view.itemId} : {}),
      }
      if (!record.url) continue
      if (!(await book.put(record))) continue
    }
  }

  return async (ctx) => {
    if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
    const {person, sessionId} = ctx.auth
    const who = `${ctx.auth.person.name}`
    if (!authorize(person, 'enqueue')) {
      ctx.log.warn('download', `a device of ${who} asked for a download and may not download`)
      throw new HttpError(403, 'You do not have permission to download here.')
    }
    const host = await hostOf(person.id, person.name)
    const device = deps.deviceName?.(sessionId) ?? 'a device'
    void settle(person.id).catch(() => undefined)

    if (ctx.method === 'POST' && ctx.pathname === BASE) {
      const answer = await host.handle({deviceId: sessionId, name: device}, await ctx.readJson())
      const reply = answer.body as {error?: string; message?: string}
      if (answer.status >= 300) ctx.log.warn('download', `${who}'s device "${device}" asked for a download and it was not accepted: ${reply.message ?? reply.error ?? answer.status}`)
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

    const one = /^\/api\/v1\/sync\/jobs\/([0-9a-f-]{36})\/(pause|resume|cancel|retry|picture)$/i.exec(ctx.pathname)
    if (one) {
      const requestId = one[1].toLowerCase()
      // a picture is the person's, whichever of their devices asked for the download (the history shows it on every one); the actions stay the asking device's
      const jobId = one[2] === 'picture' ? host.requests().find((request) => request.requestId === requestId)?.jobId : host.jobIdOf(sessionId, requestId)
      if (!jobId) throw new HttpError(404, 'No such request.')
      if (one[2] === 'picture') {
        if (ctx.method !== 'GET') throw new HttpError(405, 'Not allowed.')
        const picture = /^data:(image\/[a-z]+);base64,(.+)$/s.exec((await deps.jobs.picture(jobId)) ?? '')
        if (!picture) throw new HttpError(404, 'No picture.')
        const bytes = Buffer.from(picture[2], 'base64')
        ctx.res.writeHead(200, {'content-type': picture[1], 'content-length': bytes.length, 'cache-control': 'private, max-age=3600'})
        ctx.res.end(bytes)
        return true
      }
      if (ctx.method !== 'POST') throw new HttpError(405, 'Not allowed.')
      const action = one[2] as JobAction
      const title = deps.jobs.view(jobId)?.title ?? '(a link)'
      try {
        await deps.jobs.act(person.id, jobId, action)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'The download could not be changed.'
        ctx.log.error('download', `${who}'s device "${device}" asked to ${action} "${title}" and it did not work: ${message}`)
        throw new HttpError(409, message)
      }
      ctx.log.info('download', `${who}'s device "${device}" ${ACTIONS[action]} "${title}"`)
      void settle(person.id).catch(() => undefined)
      return ctx.json(200, {requestId, view: deps.jobs.view(jobId) ?? null}), true
    }
    throw new HttpError(404, 'Not found.')
  }
}
