// A person's download history, the same on every device (FILES-AND-PLACES section 7). Only the person's own; other people's never show.
//   GET    /api/v1/sync/history?since=<cursor>   {cursor, records}: what changed after the cursor (a removed one is {id, removed: true})
//   POST   /api/v1/sync/history                  {records: [...]}: a device's finished downloads, once each by id; {cursor, added}
//   DELETE /api/v1/sync/history/<id>             removes one from every device (the media is never touched); {cursor}
import type {DownloadRecord} from '../../../packages/shared/devices.js'
import {cleanRecord, HISTORY_BATCH as MAX_PER_POST, type HistoryBook} from '../../../packages/engine/server/serverHistory.js'
import type {Logger} from '../log.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/sync/history'

export type HistoryDeps = {
  history: HistoryBook
  /** The name and platform a device goes by (its enrolled values). */
  device?: (sessionId: string) => {name: string; platform?: string} | undefined
  log: Logger
}

export function createHistoryRoutes(deps: HistoryDeps): (ctx: RouteContext) => Promise<boolean> {
  return async (ctx) => {
    if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
    const {person, sessionId} = ctx.auth
    const store = await deps.history.of(person.id)
    const device = deps.device?.(sessionId)

    if (ctx.method === 'GET' && ctx.pathname === BASE) {
      const raw = Number(new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('since') ?? 0)
      const since = Number.isSafeInteger(raw) && raw > 0 ? raw : 0
      return ctx.json(200, store.since(since), {'cache-control': 'no-store'}), true
    }

    if (ctx.method === 'POST' && ctx.pathname === BASE) {
      const body = await ctx.readJson()
      if (!Array.isArray(body.records) || body.records.length > MAX_PER_POST) throw new HttpError(400, 'The records are not valid.')
      const records: DownloadRecord[] = []
      for (const raw of body.records) {
        const record = cleanRecord(raw)
        // the device is who it was enrolled as, whatever the body says; a device never writes a record for the server
        if (record) records.push({...record, where: 'device', ranOn: device?.name ?? record.ranOn, ...(device?.platform === 'android' || device?.platform === 'windows' || device?.platform === 'macos' ? {platform: device.platform} : {})})
      }
      const added = await store.add(records)
      if (added) ctx.log.info('download', `${person.name}'s device "${device?.name ?? 'a device'}" added ${added} ${added === 1 ? 'download' : 'downloads'} to the history`)
      return ctx.json(200, {cursor: store.cursor, added}), true
    }

    if (ctx.method === 'DELETE' && ctx.pathname.startsWith(`${BASE}/`)) {
      let id: string
      try {
        id = decodeURIComponent(ctx.pathname.slice(BASE.length + 1))
      } catch {
        throw new HttpError(400, 'The id is not valid.')
      }
      if (!/^[\w.:-]{1,100}$/.test(id)) throw new HttpError(400, 'The id is not valid.')
      const title = store.get(id)?.title ?? 'a download'
      await store.remove(id)
      ctx.log.info('download', `${person.name}'s device "${device?.name ?? 'a device'}" removed "${title}" from the history`)
      return ctx.json(200, {cursor: store.cursor}), true
    }
    throw new HttpError(404, 'Not found.')
  }
}
