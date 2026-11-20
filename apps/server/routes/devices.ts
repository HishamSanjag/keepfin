// Apps that sync with this server: enrolling one (answers with its token, once), listing a person's, revoking one.
import type {PublicPerson} from '../accounts.js'
import type {Devices} from '../devices.js'
import type {PersonSyncSource} from '../../../packages/engine/library/personSync.js'
import type {Logger} from '../log.js'
import {HttpError, type RouteContext} from './context.js'

const BASE = '/api/v1/devices'

export type DevicesDeps = {devices: Devices; source?: PersonSyncSource}

/** POST /api/v1/devices for an already-checked [person]: makes the token. */
export async function enrollDevice(deps: DevicesDeps, person: PublicPerson, body: Record<string, unknown>, address: string, log: Logger): Promise<unknown> {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const platform = typeof body.platform === 'string' ? body.platform.trim() : ''
  if (!name || name.length > 80 || !platform || platform.length > 40) throw new HttpError(400, 'A device needs a name and a platform.')
  const publicKey = typeof body.publicKey === 'string' && body.publicKey.length <= 1024 ? body.publicKey : undefined
  const mine = await deps.source?.libraryFor(person.id)
  if (!mine) throw new HttpError(409, 'You have no library here yet.')
  const {device, token} = deps.devices.enroll(person.id, {name, platform, publicKey})
  log.info('auth', `device enrolled: "${device.name}" (${device.platform}) for ${person.name} from ${address}`)
  return {deviceId: device.id, token, personId: person.id, libraryId: mine.libraryId, serverId: deps.devices.serverId}
}

/** GET /api/v1/devices and DELETE /api/v1/devices/<id> for a signed-in browser. True when it answered. */
export async function deviceRoutes(ctx: RouteContext, deps: Partial<DevicesDeps>): Promise<boolean> {
  if (ctx.pathname !== BASE && !ctx.pathname.startsWith(`${BASE}/`)) return false
  const {devices} = deps
  if (!devices) throw new HttpError(404, 'Not found.')
  const person = ctx.auth.person
  if (ctx.pathname === BASE && ctx.method === 'GET') return ctx.json(200, {devices: devices.list(person.id)}), true
  const id = ctx.pathname.slice(BASE.length + 1)
  if (ctx.method !== 'DELETE' || !/^[0-9a-f]{16}$/.test(id)) throw new HttpError(404, 'Not found.')
  const device = devices.get(id)
  if (!device) throw new HttpError(404, 'Not found.')
  if (device.personId !== person.id && person.role !== 'owner') {
    ctx.log.warn('auth', `device revoke refused: ${person.name} tried to remove another person's device`)
    throw new HttpError(403, 'You can only remove your own devices.')
  }
  devices.revoke(id)
  ctx.log.info('auth', `device removed: "${device.name}" by ${person.name}`)
  return ctx.json(200, {ok: true}), true
}
