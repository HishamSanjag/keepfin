// The pictures of a person's own library (the records' art folder) for their devices, so a cover made anywhere reaches every place (R5).
//   GET /api/v1/sync/libraries/<id>/art           {art: [{name, size}]}
//   GET /api/v1/sync/libraries/<id>/art/<name>    one picture
//   PUT /api/v1/sync/libraries/<id>/art/<name>    one picture in (checked as an image, written whole or not at all)
import {randomBytes} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {renameWithRetry} from '../../../packages/engine/fsutil.js'
import {artIdOf, artTypes, isFrameArt, MAX_ART_BYTES, removeFrameArt, sniffImage} from '../../../packages/engine/library/art.js'
import type {PersonSyncLibrary} from '../../../packages/engine/library/personSync.js'
import {recordsPath} from '../../../packages/engine/store/keepfinFolder.js'
import {HttpError, type RouteContext} from './context.js'
import {sendFile} from './syncFiles.js'

/** A picture's file name: an item id and one of the picture extensions, never a path. */
export const ART_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.~%-]{0,200}\.(jpg|png|webp)$/

async function hasRealArt(dir: string, id: string): Promise<boolean> {
  for (const ext of Object.keys(artTypes)) if ((await fs.stat(path.join(dir, `${id}.${ext}`)).catch(() => undefined))?.isFile()) return true
  return false
}

const artDir = (mine: PersonSyncLibrary) => path.join(recordsPath(mine.lib.root, mine.lib.records), 'art')

/** One summary line per burst of pictures from a device, not one per file. */
export function artTally(log: RouteContext['log'], quietMs = 3000): (who: string, verb: 'sent' | 'took') => void {
  const open = new Map<string, {count: number; timer: NodeJS.Timeout}>()
  return (who, verb) => {
    const key = `${who}|${verb}`
    const had = open.get(key)
    if (had) clearTimeout(had.timer)
    const count = (had?.count ?? 0) + 1
    const timer = setTimeout(() => {
      open.delete(key)
      log.info('library', `${who} ${verb} ${count} ${count === 1 ? 'picture' : 'pictures'}`)
    }, quietMs)
    timer.unref?.()
    open.set(key, {count, timer})
  }
}

/** Handles the art routes below one library (`rest` is what follows `.../art`); the caller checked the library is the person's own. */
export async function artRoute(ctx: RouteContext, mine: PersonSyncLibrary, rest: string[], who: string, tally: ReturnType<typeof artTally>, room: ((bytes: number) => string | undefined) | undefined, maxRange: number): Promise<boolean> {
  const dir = artDir(mine)
  if (rest.length === 0 && ctx.method === 'GET') {
    const art: {name: string; size: number}[] = []
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      if (!ART_NAME.test(name)) continue
      const stat = await fs.stat(path.join(dir, name)).catch(() => undefined)
      if (stat?.isFile()) art.push({name, size: stat.size})
    }
    return ctx.json(200, {art}, {'cache-control': 'no-store'}), true
  }
  if (rest.length !== 1) return false
  let name: string
  try {
    name = decodeURIComponent(rest[0])
  } catch {
    throw new HttpError(400, 'The picture name is not valid.')
  }
  if (!ART_NAME.test(name)) throw new HttpError(400, 'The picture name is not valid.')
  const file = path.join(dir, name)
  if (ctx.method === 'GET' || ctx.method === 'HEAD') {
    const ext = name.slice(name.lastIndexOf('.') + 1)
    await sendFile(ctx.req, ctx.res, file, `"art:${name}"`, maxRange, artTypes[ext])
    if (ctx.method === 'GET') tally(who, 'took')
    return true
  }
  if (ctx.method === 'PUT') {
    const size = Number(ctx.req.headers['content-length'] ?? -1)
    if (!Number.isSafeInteger(size) || size <= 0) throw new HttpError(411, 'The size of the picture is needed.')
    if (size > MAX_ART_BYTES) throw new HttpError(413, 'The picture is too large.')
    const have = await fs.stat(file).catch(() => undefined)
    if (have?.isFile() && have.size === size) return ctx.req.resume(), ctx.json(200, {stored: false, have: true}), true
    // a stand-in cut from a video frame never replaces a real picture
    if (isFrameArt(name) && (await hasRealArt(dir, artIdOf(name)))) return ctx.req.resume(), ctx.json(200, {stored: false, have: true}), true
    const message = room?.(size)
    if (message) throw new HttpError(507, message)
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of ctx.req) {
      total += (chunk as Buffer).length
      if (total > size) throw new HttpError(400, 'The picture is longer than it said.')
      chunks.push(chunk as Buffer)
    }
    if (total !== size) throw new HttpError(400, 'The picture is shorter than it said.')
    const bytes = Buffer.concat(chunks)
    if (!sniffImage(bytes)) throw new HttpError(422, 'That is not a picture the library can use.')
    await fs.mkdir(dir, {recursive: true})
    const temp = `${file}.${randomBytes(6).toString('hex')}.part`
    try {
      await fs.writeFile(temp, bytes)
      await renameWithRetry(temp, file)
    } catch (error) {
      await fs.rm(temp, {force: true}).catch(() => undefined)
      ctx.log.error('library', `${who} sent a picture that could not be kept: ${error instanceof Error ? error.message : String(error)}`)
      throw new HttpError(500, 'The picture could not be kept.')
    }
    if (!isFrameArt(name)) await removeFrameArt(dir, artIdOf(name)).catch(() => undefined)
    tally(who, 'sent')
    return ctx.json(200, {stored: true, have: false}), true
  }
  return false
}
