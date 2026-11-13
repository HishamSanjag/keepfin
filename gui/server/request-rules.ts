// What a browser may not put in a request: paths on the server's disk, folders outside the media folder, and cover files or links.
import fs from 'node:fs'
import path from 'node:path'
import {HttpError} from './routes/context.js'

type Req = {op: string} & Record<string, unknown>

const INVALID = 'The request is not valid.'
const SPACES = 'Spaces on the server live inside the media folder.'

/** Fields that name a place on the server's disk; a browser never sends them (the server picks files itself). */
const FORBIDDEN_FIELDS: Record<string, string[]> = {
  importCookies: ['path'],
  libraryImport: ['paths', 'path'],
  libraryAddFrom: ['paths', 'path'],
}

const FOLDER_OPS = new Set(['spaceSave', 'spaceReorder', 'updateSettings'])
const DATA_COVER = /^data:image\/(jpeg|png|webp);base64,/i

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Folders a request sets: a space's folder, the default download folder, and the spaces inside a settings patch. */
function foldersOf(request: Req): unknown[] {
  const found: unknown[] = []
  if (isRecord(request.spaceDef)) found.push(request.spaceDef.folder)
  const settings = request.settings
  if (isRecord(settings)) {
    found.push(settings.outDir)
    const library = settings.library
    if (isRecord(library) && Array.isArray(library.spaces)) for (const space of library.spaces) if (isRecord(space)) found.push(space.folder)
  }
  return found.filter((folder) => folder !== undefined)
}

/** The real path of the nearest folder that exists, so a symlink cannot lead out of the media folder. */
function realNearest(target: string): string {
  let current = target
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), path.relative(current, target))
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return target
      current = parent
    }
  }
}

export function inside(root: string, folder: unknown): boolean {
  if (typeof folder !== 'string' || !path.isAbsolute(folder) || folder.includes('\0')) return false
  const base = realNearest(path.resolve(root))
  const target = realNearest(path.resolve(folder))
  return target === base || target.startsWith(base.endsWith(path.sep) ? base : base + path.sep)
}

/** Throws a 400 for a request a browser must not make. [mediaRoot] is the media folder (KEEPFIN_MEDIA). */
export function checkBrowserRequest(request: Req, mediaRoot?: string): void {
  for (const field of FORBIDDEN_FIELDS[request.op] ?? []) if (field in request) throw new HttpError(400, INVALID)
  if (request.op === 'libraryEditInfo' && isRecord(request.info) && request.info.cover !== undefined) {
    const cover = request.info.cover
    if (typeof cover !== 'string' || !DATA_COVER.test(cover)) throw new HttpError(400, 'A cover must be an image added in the page.')
  }
  if (mediaRoot && FOLDER_OPS.has(request.op) && !foldersOf(request).every((folder) => inside(mediaRoot, folder))) throw new HttpError(400, SPACES)
}
