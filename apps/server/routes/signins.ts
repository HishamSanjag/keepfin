import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import path from 'node:path'
import {randomBytes} from 'node:crypto'
import {authorize} from '../permissions.js'
import type {SignInPolicy} from '../signin-policy.js'
import {HttpError, type RouteContext} from './context.js'

export type SignInDeps = {
  /** `<config>/server`; private temp files for cookie imports live in its `tmp` folder. */
  dataDir: string
  /** Keeps the cookies file as the caller's own sign-ins. */
  importCookiesFile(file: string, caller: {personId: string; role: 'owner' | 'person'}): Promise<unknown>
  /** Tells the host the server's sign-ins are used differently now (earlier answers are dropped). */
  policyChanged(): void
  policy?: SignInPolicy
}

/** A person's own cookies file, and the owner's switch for members using the server's sign-ins. Returns true when it handled the request. */
export async function signInRoutes(ctx: RouteContext, deps: SignInDeps): Promise<boolean> {
  const {pathname, method, auth, json} = ctx
  if (pathname === '/api/v1/cookies' && method === 'POST') {
    if (!authorize(auth.person, 'clearCookies')) throw new HttpError(403, 'You do not have permission for this.')
    const text = await ctx.readText()
    const dir = path.join(deps.dataDir, 'tmp')
    mkdirSync(dir, {recursive: true, mode: 0o700})
    const file = path.join(dir, `cookies-${randomBytes(8).toString('hex')}.txt`)
    writeFileSync(file, text, {mode: 0o600})
    try {
      const result = await deps.importCookiesFile(file, {personId: auth.person.id, role: auth.person.role})
      return json(200, {result}), true
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'The cookies could not be imported.')
    } finally {
      rmSync(file, {force: true})
    }
  }
  if (pathname === '/api/v1/signins/policy') {
    if (method !== 'GET' && method !== 'PATCH') throw new HttpError(405, 'Not allowed.')
    if (!deps.policy) throw new HttpError(404, 'Not found.')
    if (auth.person.role !== 'owner') throw new HttpError(403, 'Only an owner can change this.')
    if (method === 'PATCH') {
      const body = await ctx.readJson()
      if (typeof body.membersMayUseServer !== 'boolean') throw new HttpError(400, 'Choose on or off.')
      if (body.membersMayUseServer !== deps.policy.membersMayUseServer()) {
        deps.policy.set(body.membersMayUseServer)
        deps.policyChanged()
        ctx.log.info('people', `members ${body.membersMayUseServer ? 'may now' : 'may no longer'} use the server's sign-ins (changed by "${auth.person.name}")`)
      }
    }
    return json(200, {membersMayUseServer: deps.policy.membersMayUseServer()}), true
  }
  return false
}