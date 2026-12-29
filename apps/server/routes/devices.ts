// Enrolling an app that syncs with this server: it answers with its token, once. Listing and signing out are with the browsers (people.ts).
import type {PublicPerson} from '../accounts.js'
import type {Devices} from '../devices.js'
import type {PersonSyncSource} from '../../../packages/engine/library/personSync.js'
import type {Logger} from '../log.js'
import {HttpError} from './context.js'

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
