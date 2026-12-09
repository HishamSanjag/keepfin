import {readFileSync, statfsSync} from 'node:fs'
import {describeHostFolder, hostFolder} from '../hostPaths.js'
import {HttpError, type RouteContext} from './context.js'

type Where = {inside: string; where: string; saved: boolean}

function describe(dir: string, mountinfo: string | undefined): Where {
  if (mountinfo === undefined) return {inside: dir, where: dir, saved: true}
  const folder = hostFolder(dir, mountinfo)
  return {inside: dir, where: describeHostFolder(folder), saved: folder.kind === 'folder'}
}

function readMountinfo(): string | undefined {
  try {
    return readFileSync('/proc/self/mountinfo', 'utf8')
  } catch {
    return undefined
  }
}

/** GET /api/v1/server/storage: where the media and settings folders really live (owners only, for the first-start guide). */
export async function storageRoutes(ctx: RouteContext, deps: {mediaRoot?: string; configDir: string}): Promise<boolean> {
  if (ctx.pathname !== '/api/v1/server/storage' || ctx.method !== 'GET') return false
  if (ctx.auth.person.role !== 'owner') throw new HttpError(403, 'You do not have permission for this.')
  const mountinfo = readMountinfo()
  const media = deps.mediaRoot ?? deps.configDir
  const out: Record<string, unknown> = {media: describe(media, mountinfo), config: describe(deps.configDir, mountinfo)}
  try {
    const fs = statfsSync(media)
    out.freeBytes = Number(fs.bavail) * Number(fs.bsize)
    out.totalBytes = Number(fs.blocks) * Number(fs.bsize)
  } catch {
    // the sizes are left out when the disk cannot be read
  }
  ctx.log.info('server', `storage looked at by "${ctx.auth.person.name}"`)
  return ctx.json(200, out), true
}
