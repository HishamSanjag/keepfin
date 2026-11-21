// Files of shared spaces over the server's routes: a kept file comes down resumably and is checked against its hash before it is put in place.
import {createHash} from 'node:crypto'
import {createReadStream, createWriteStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import {renameWithRetry} from '../fsutil.js'
import {collect} from '../net/client.js'
import type {ServerClient} from './serverClient.js'

export type SharedClient = Pick<ServerClient, 'request' | 'json'>

const hashOf = (file: string) =>
  new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')))
  })

/** Brings the file of [itemId] to [target]; false when the server does not (or no longer) offer it, or the bytes do not match their hash. */
export async function fetchSharedFile(client: SharedClient, hex: string, itemId: string, staged: string, target: string, signal?: AbortSignal): Promise<boolean> {
  await fs.mkdir(path.dirname(staged), {recursive: true})
  for (let attempt = 0; attempt < 2; attempt++) {
    const have = await fs.stat(staged).then((s) => s.size, () => 0)
    const response = await client.request('GET', `/v1/revisions/${hex}?item=${encodeURIComponent(itemId)}`, {headers: have > 0 ? {range: `bytes=${have}-`} : {}, timeoutMs: 120_000, signal})
    if (response.status === 416) {
      // the part is not a prefix of the file: start again
      response.res.resume()
      await fs.rm(staged, {force: true})
      continue
    }
    if (response.status !== 200 && response.status !== 206) {
      response.res.resume()
      return false
    }
    const resumed = response.status === 206 && have > 0
    if (!resumed && have > 0) await fs.rm(staged, {force: true})
    const out = createWriteStream(staged, {flags: resumed ? 'a' : 'w'})
    await new Promise<void>((resolve, reject) => {
      response.res.on('error', reject)
      out.on('error', reject)
      out.on('finish', resolve)
      response.res.pipe(out)
    })
    if ((await hashOf(staged)) !== hex) {
      await fs.rm(staged, {force: true})
      return false
    }
    await fs.mkdir(path.dirname(target), {recursive: true})
    await renameWithRetry(staged, target)
    return true
  }
  return false
}

/** Saves the cover of [itemId]; false when there is none. */
export async function fetchSharedArt(client: SharedClient, itemId: string, target: string, signal?: AbortSignal): Promise<boolean> {
  const response = await client.request('GET', `/api/v1/sync/shared/art/${encodeURIComponent(itemId)}`, {timeoutMs: 30_000, signal})
  if (response.status !== 200) return void response.res.resume(), false
  const bytes = await collect(response.res, 8 * 1024 * 1024)
  await fs.mkdir(path.dirname(target), {recursive: true})
  await fs.writeFile(target, bytes)
  return true
}
