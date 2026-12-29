// Files over the sync routes: a library file out with Range (the same answers as the device protocol's revisions), a device's file in.
import {createHash, randomBytes} from 'node:crypto'
import {createReadStream, createWriteStream, existsSync, renameSync} from 'node:fs'
import fs from 'node:fs/promises'
import type http from 'node:http'
import path from 'node:path'
import {HttpError} from './context.js'

/** GET/HEAD of one file with a single Range; answers like net/server.ts: 200, 206 or 416. */
export async function sendFile(req: http.IncomingMessage, res: http.ServerResponse, file: string, etag: string, maxRange: number, contentType = 'application/octet-stream', onSent?: (sent: {file: string; size: number}) => void): Promise<void> {
  const stat = await fs.stat(file).catch(() => undefined)
  if (!stat?.isFile()) throw new HttpError(404, 'This file is not here.')
  let start = 0
  let end = stat.size - 1
  let status = 200
  const range = req.headers.range
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!m || (m[1] === '' && m[2] === '')) throw new HttpError(416, 'The range is not valid.')
    if (m[1] === '') start = Math.max(0, stat.size - Number(m[2]))
    else {
      start = Number(m[1])
      if (m[2] !== '') end = Math.min(end, Number(m[2]))
    }
    if (start > end || start >= stat.size || end - start + 1 > maxRange) {
      res.writeHead(416, {'content-range': `bytes */${stat.size}`})
      return void res.end()
    }
    status = 206
  }
  const headers: http.OutgoingHttpHeaders = {'content-type': contentType, 'accept-ranges': 'bytes', 'content-length': end - start + 1, etag, 'cache-control': 'no-store', 'x-keepfin-name': encodeURIComponent(path.basename(file))}
  if (status === 206) headers['content-range'] = `bytes ${start}-${end}/${stat.size}`
  res.writeHead(status, headers)
  if (req.method === 'HEAD' || stat.size === 0) return void res.end()
  const stream = createReadStream(file, {start, end})
  res.on('close', () => stream.destroy())
  await new Promise<void>((resolve) => {
    stream.on('error', () => (res.destroy(), resolve()))
    res.on('close', resolve)
    stream.on('end', resolve)
    stream.pipe(res)
  })
  // the last byte went out and the connection stayed whole: one completed send (a device that resumes counts once, at its end)
  if (end === stat.size - 1 && res.writableFinished) onSent?.({file, size: stat.size})
}

/** Streams the request body to [target] (never over an existing file): 422 when its SHA-256 is not [hex], 400 when it is not [size] bytes long. */
export async function receiveFile(req: http.IncomingMessage, target: string, hex: string, size: number): Promise<void> {
  await fs.mkdir(path.dirname(target), {recursive: true})
  if (await fs.stat(target).then(() => true, () => false)) throw new HttpError(409, 'A file is already there.')
  const temp = `${target}.${randomBytes(6).toString('hex')}.part`
  const hash = createHash('sha256')
  let received = 0
  const out = createWriteStream(temp, {flags: 'wx'})
  try {
    await new Promise<void>((resolve, reject) => {
      out.on('error', reject)
      out.on('finish', resolve)
      req.on('error', reject)
      req.on('aborted', () => reject(new HttpError(400, 'The upload was interrupted.')))
      req.on('data', (chunk: Buffer) => {
        received += chunk.length
        if (received > size) return reject(new HttpError(400, 'The file is longer than it said.'))
        hash.update(chunk)
        if (!out.write(chunk)) {
          req.pause()
          out.once('drain', () => req.resume())
        }
      })
      req.on('end', () => out.end())
    })
    if (received !== size) throw new HttpError(400, 'The file is shorter than it said.')
    if (hash.digest('hex') !== hex) throw new HttpError(422, 'The file is not the one its hash names.')
    // another upload may have taken the place while this one came in: nothing runs between the look and the rename
    if (existsSync(target)) throw new HttpError(409, 'A file is already there.')
    renameSync(temp, target)
  } catch (error) {
    out.destroy()
    await fs.rm(temp, {force: true}).catch(() => undefined)
    throw error
  }
}
