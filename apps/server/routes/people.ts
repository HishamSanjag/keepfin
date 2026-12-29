import type {Accounts, PersonChanges} from '../accounts.js'
import {clearCookie, type Sessions} from '../sessions.js'
import type {Throttle} from '../throttle.js'
import type {Primary} from '../primary.js'
import {formatBytes} from '../log.js'
import type {Devices} from '../devices.js'
import type {Photos} from '../photos.js'
import {HttpError, type RouteContext} from './context.js'

export type PeopleDeps = {
  accounts: Accounts
  sessions: Sessions
  /** The apps that sync as someone: listed with the browsers, and signed out with them. */
  devices?: Devices
  throttle: Throttle
  /** Profile photos: the version rides on each person, and a removed person's photo goes. */
  photos?: Photos
  /** The first owner, who cannot be removed. */
  primary?: Primary
  /** A removed person's own stored data goes with them. */
  people?: {remove(personId: string): void}
  /** Closes the host's open stores for a removed person; runs before their folder is deleted. */
  forgetPerson?(personId: string): Promise<void>
  /** Each person's own library: what they hold, their first spaces, and what happens to it when they are removed. */
  library?: {
    usage(): Record<string, {items: number; bytes: number}>
    welcome(personId: string): Promise<void>
    remove(personId: string, choice: 'delete' | 'move', to: string): Promise<{spaces: number; items: number}>
  }
}

const NOT_OWNER = 'You do not have permission for this.'

/** Runs an accounts call; its plain-language errors become 400s (404 when the person is unknown). */
async function guarded<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'That did not work.'
    throw new HttpError(/not found/i.test(message) ? 404 : 400, message)
  }
}

const lastSegment = (pathname: string, prefix: string) => {
  const rest = pathname.slice(prefix.length)
  return rest && !rest.includes('/') ? decodeURIComponent(rest) : undefined
}

/** Returns true when it handled the request. */
export async function peopleRoutes(ctx: RouteContext, deps: PeopleDeps): Promise<boolean> {
  const {pathname, method, auth, json} = ctx
  const {accounts, sessions, throttle} = deps
  const owner = auth.person.role === 'owner'
  const requireOwner = () => {
    if (!owner) throw new HttpError(403, NOT_OWNER)
  }
  const noContent = () => json(204, undefined)
  const withPhoto = <T extends {id: string}>(person: T): T & {photo?: number} => {
    const photo = deps.photos?.version(person.id)
    return photo === undefined ? person : {...person, photo}
  }

  if (pathname === '/api/v1/me/password' && method === 'POST') {
    const body = await ctx.readJson()
    const key = `name:${auth.person.name.trim().toLowerCase()}|${ctx.clientAddress()}`
    const wait = throttle.retryAfterMs(key)
    if (wait > 0) return json(429, {error: 'Too many attempts. Try again later.'}, {'Retry-After': String(Math.ceil(wait / 1000))}), true
    const current = typeof body.current === 'string' ? body.current : ''
    if (!(await accounts.verify(auth.person.name, current))) {
      throttle.fail(key)
      throw new HttpError(400, 'The current password is not right.')
    }
    throttle.succeed(key)
    await guarded(() => accounts.setPassword(auth.person.id, auth.person.id, String(body.password ?? '')))
    sessions.revokeOthers(auth.person.id, auth.sessionId)
    deps.devices?.signOutPerson(auth.person.id)
    ctx.log.info('people', `password changed by "${auth.person.name}"`)
    return noContent(), true
  }

  // what you hold and your limit, for Settings > Account
  if (pathname === '/api/v1/me/storage' && method === 'GET') {
    const held = deps.library?.usage()[auth.person.id]
    return json(200, {bytes: held?.bytes ?? 0, items: held?.items ?? 0, ...(auth.person.storageLimit ? {limit: auth.person.storageLimit} : {})}), true
  }

  if (pathname === '/api/v1/sessions' && method === 'GET') {
    const all = owner && new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('all') === '1'
    const ids = all ? accounts.list().map((p) => p.id) : [auth.person.id]
    const list = ids.flatMap((id) => [
      ...sessions.list(id).map((s) => ({
        id: s.id,
        ...(all ? {personId: s.personId} : {}),
        kind: 'browser',
        label: s.label,
        address: s.address,
        created: s.created,
        lastUsed: s.lastSeen,
        current: s.id === auth.sessionId,
      })),
      ...(deps.devices?.list(id) ?? []).map((d) => ({
        id: d.id,
        ...(all ? {personId: d.personId} : {}),
        kind: 'device',
        label: d.name,
        address: '',
        created: d.createdAt,
        lastUsed: d.lastSeenAt,
        current: false,
      })),
    ])
    return json(200, {sessions: list}), true
  }

  if (pathname.startsWith('/api/v1/sessions/') && method === 'DELETE') {
    const id = lastSegment(pathname, '/api/v1/sessions/')
    const target = id ? sessions.list(auth.person.id).find((s) => s.id === id) ?? (owner ? accounts.list().flatMap((p) => sessions.list(p.id)).find((s) => s.id === id) : undefined) : undefined
    if (!target) {
      const device = id ? deps.devices?.get(id) : undefined
      if (!device || (device.personId !== auth.person.id && !owner)) throw new HttpError(404, 'Not found.')
      deps.devices!.revoke(device.id)
      ctx.log.info('auth', `device removed: "${device.name}" by ${auth.person.name}`)
      return noContent(), true
    }
    sessions.revoke(target.id)
    ctx.log.info('auth', `session ended by "${auth.person.name}" (${target.address})`)
    if (target.id === auth.sessionId) return json(204, undefined, {'Set-Cookie': clearCookie(ctx.secure())}), true
    return noContent(), true
  }

  if (pathname === '/api/v1/people' || pathname.startsWith('/api/v1/people/')) {
    requireOwner()
    const by = auth.person.id
    if (pathname === '/api/v1/people') {
      if (method === 'GET') {
        const first = deps.primary?.get()
        const usage = deps.library?.usage() ?? {}
        const held = (person: {id: string}) => ({items: usage[person.id]?.items ?? 0, bytes: usage[person.id]?.bytes ?? 0})
        return json(200, {people: accounts.list().map((person) => ({...withPhoto(person), ...held(person), ...(person.id === first ? {primary: true} : {})}))}), true
      }
      if (method === 'POST') {
        const body = await ctx.readJson()
        const created = await guarded(() =>
          accounts.add(by, {
            name: body.name as string,
            password: body.password as string,
            role: body.role as 'owner' | 'person',
            permissions: body.permissions as PersonChanges['permissions'],
          }),
        )
        ctx.log.info('people', `person added by "${auth.person.name}": "${created.name}" (${created.role})`)
        await deps.library?.welcome(created.id)
        return json(201, {person: withPhoto(accounts.get(created.id)!)}), true
      }
      throw new HttpError(405, 'Not allowed.')
    }
    const rest = pathname.slice('/api/v1/people/'.length)
    const [rawId, extra, ...more] = rest.split('/')
    const id = decodeURIComponent(rawId)
    if (!id || more.length) throw new HttpError(404, 'Not found.')
    if (extra === 'password' && method === 'POST') {
      const body = await ctx.readJson()
      await guarded(() => accounts.setPassword(by, id, String(body.password ?? '')))
      sessions.revokePerson(id)
      deps.devices?.signOutPerson(id)
      ctx.log.info('people', `password reset by "${auth.person.name}" for "${accounts.get(id)?.name}"`)
      return noContent(), true
    }
    if (extra === undefined && method === 'PATCH') {
      const body = await ctx.readJson()
      const changes: PersonChanges = {}
      if (body.name !== undefined) changes.name = body.name as string
      if (body.role !== undefined) changes.role = body.role as 'owner' | 'person'
      if (body.permissions !== undefined) changes.permissions = body.permissions as PersonChanges['permissions']
      if (body.storageLimit !== undefined) changes.storageLimit = body.storageLimit as PersonChanges['storageLimit']
      const before = accounts.get(id)
      const updated = await guarded(() => accounts.update(by, id, changes))
      const what = [
        changes.name !== undefined && `renamed from "${before?.name}"`,
        changes.role !== undefined && `role ${before?.role} to ${updated.role}`,
        changes.storageLimit !== undefined && `storage limit ${updated.storageLimit ? `set to ${formatBytes(updated.storageLimit)}` : 'removed'}`,
        changes.permissions !== undefined && `permissions ${Object.entries(updated.permissions).filter(([, on]) => on).map(([key]) => key).join('+') || 'none'}`,
      ].filter(Boolean)
      ctx.log.info('people', `person changed by "${auth.person.name}": "${updated.name}" ${what.join(', ') || 'no changes'}`)
      return json(200, {person: withPhoto(accounts.get(updated.id)!)}), true
    }
    if (extra === undefined && method === 'DELETE') {
      if (id === deps.primary?.get()) throw new HttpError(400, 'The first owner cannot be removed.')
      const removed = accounts.get(id)
      await guarded(() => accounts.checkRemove(by, id))
      // what happens to their library is the remover's choice; without one a person who has items is not removed
      const choice = new URL(ctx.req.url ?? '/', 'http://local').searchParams.get('library')
      const held = deps.library?.usage()[id]
      if (held?.items && choice !== 'delete' && choice !== 'move')
        return json(409, {error: 'Choose what happens to their library: delete it, or move it to you.', needsChoice: true, items: held.items, bytes: held.bytes}), true
      // with no items there is nothing to lose: their empty spaces just go
      if (deps.library) await deps.library.remove(id, choice === 'move' ? 'move' : 'delete', by)
      await guarded(() => accounts.remove(by, id))
      ctx.log.info('people', `person removed by "${auth.person.name}": "${removed?.name}"`)
      await deps.forgetPerson?.(id)
      deps.people?.remove(id)
      deps.photos?.remove(id)
      sessions.revokePerson(id)
      return noContent(), true
    }
    throw new HttpError(405, 'Not allowed.')
  }

  return false
}
