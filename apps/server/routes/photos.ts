import type {Accounts} from '../accounts.js'
import {MAX_PHOTO_BYTES, Photos} from '../photos.js'
import {HttpError, type RouteContext} from './context.js'

const PEOPLE = '/api/v1/people/'

async function readImage(ctx: RouteContext): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of ctx.req) {
    size += (chunk as Buffer).length
    if (size > MAX_PHOTO_BYTES) throw new HttpError(413, 'That photo is too big. Pick a smaller one.')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

/** Profile photos: your own (put, delete) and anyone's (get). Returns true when it handled the request. */
export async function photoRoutes(ctx: RouteContext, deps: {accounts: Accounts; photos: Photos}): Promise<boolean> {
  const {pathname, method, auth, res} = ctx
  const {accounts, photos} = deps

  if (pathname === '/api/v1/me/photo' && method === 'PUT') {
    const type = (String(ctx.req.headers['content-type'] ?? '').split(';')[0] ?? '').trim().toLowerCase()
    if (!Photos.allows(type)) throw new HttpError(415, 'The photo must be a WebP, JPEG or PNG image.')
    const declared = Number(ctx.req.headers['content-length'] ?? 0)
    if (declared > MAX_PHOTO_BYTES) throw new HttpError(413, 'That photo is too big. Pick a smaller one.')
    const bytes = await readImage(ctx)
    if (bytes.length === 0) throw new HttpError(400, 'The photo is empty.')
    photos.put(auth.person.id, type, bytes)
    ctx.log.info('people', `photo changed by "${auth.person.name}"`)
    return ctx.json(204, undefined), true
  }

  if (pathname === '/api/v1/me/photo' && method === 'DELETE') {
    if (photos.remove(auth.person.id)) ctx.log.info('people', `photo removed by "${auth.person.name}"`)
    return ctx.json(204, undefined), true
  }

  if (pathname.startsWith(PEOPLE) && pathname.endsWith('/photo') && (method === 'GET' || method === 'HEAD')) {
    let id = ''
    try {
      id = decodeURIComponent(pathname.slice(PEOPLE.length, -'/photo'.length))
    } catch {
      // a broken address is simply not a person
    }
    const photo = !id || id.includes('/') || !accounts.get(id) ? undefined : photos.read(id)
    if (!photo) throw new HttpError(404, 'Not found.')
    const headers = {'Content-Type': photo.type, 'Content-Length': photo.bytes.length, 'Cache-Control': 'no-cache', ETag: photo.etag, 'X-Content-Type-Options': 'nosniff'}
    if (ctx.req.headers['if-none-match'] === photo.etag) return res.writeHead(304, {ETag: photo.etag, 'Cache-Control': 'no-cache'}), res.end(), true
    res.writeHead(200, headers)
    return res.end(method === 'HEAD' ? undefined : photo.bytes), true
  }

  return false
}
