// Pictures between this computer and the server (R5): after the files, the pictures the server lacks go up and the ones this PC lacks come down.
// Names are compared by listing; a picture is written whole (temp file, then rename) or not at all.
import {randomBytes} from 'node:crypto'
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import {renameWithRetry} from '../fsutil.js'
import {collect} from '../net/client.js'
import {artIdOf, artTypes, isFrameArt, MAX_ART_BYTES, removeFrameArt, sniffImage} from '../library/art.js'
import {recordsPath} from '../store/keepfinFolder.js'
import type {ServerClient} from './serverClient.js'

const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.~%-]{0,200}\.(jpg|png|webp)$/

/** [arrived]: the item ids whose picture came down. */
export type ArtReport = {uploaded: number; downloaded: number; failed: number; arrived: string[]}

export interface ServerArtDeps {
  client: Pick<ServerClient, 'request' | 'json'>
  libraryId: string
  /** The Keepfin folder root of this device's copy of the library. */
  root: string
  /** The records prefix below .keepfin/ ('' or undefined: .keepfin/ itself). */
  records?: string
  /** Other folders whose pictures also go up (this device's own art folder); they are never written to. */
  alsoUp?: string[]
  /** Moved at once. */
  concurrency?: number
  log?: (line: string) => void
}

/** Moves the pictures both ways; a picture that fails is counted and tried again on the next pass. */
export async function syncArt(deps: ServerArtDeps, signal?: AbortSignal): Promise<ArtReport> {
  const dir = path.join(recordsPath(deps.root, deps.records), 'art')
  const base = `/v1/libraries/${encodeURIComponent(deps.libraryId)}/art`
  const listed = await deps.client.json<{art?: {name: string; size: number}[]}>('GET', base, {signal})
  const server = new Map((listed.art ?? []).filter((one) => typeof one?.name === 'string' && NAME.test(one.name)).map((one) => [one.name, one.size]))
  const here = new Map<string, string>() // name -> file
  for (const folder of [...(deps.alsoUp ?? []), dir]) for (const name of await fs.readdir(folder).catch(() => [] as string[])) if (NAME.test(name)) here.set(name, path.join(folder, name))
  const ownNames = new Set(await fs.readdir(dir).catch(() => [] as string[]))

  // a real picture beats a stand-in cut from a video frame, on either side
  const realIds = (names: Iterable<string>) => new Set([...names].filter((name) => !isFrameArt(name)).map(artIdOf))
  const serverReal = realIds(server.keys())
  const hereReal = realIds([...here.keys(), ...ownNames].filter((name) => NAME.test(name)))

  const jobs: (() => Promise<'up' | 'down' | 'failed'>)[] = []
  const names: string[] = []
  for (const [name, file] of here) {
    if (server.has(name)) continue
    if (isFrameArt(name) && serverReal.has(artIdOf(name))) continue
    jobs.push(() => upload(deps, base, name, file, signal))
  }
  for (const name of server.keys()) {
    if (ownNames.has(name) || here.has(name)) continue
    const id = artIdOf(name)
    if (isFrameArt(name) && hereReal.has(id)) continue
    jobs.push(() => download(deps, base, dir, name, signal).then((r) => (r === 'down' && names.push(id), r)))
  }

  const report: ArtReport = {uploaded: 0, downloaded: 0, failed: 0, arrived: names}
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      signal?.throwIfAborted()
      const result = await jobs[next++]().catch((error) => {
        if (signal?.aborted) throw error
        return 'failed' as const
      })
      if (result === 'up') report.uploaded++
      else if (result === 'down') report.downloaded++
      else report.failed++
    }
  }
  await Promise.all(Array.from({length: Math.min(deps.concurrency ?? 3, jobs.length)}, worker))
  if (report.uploaded || report.downloaded || report.failed) deps.log?.(`pictures: ${report.uploaded} sent, ${report.downloaded} received${report.failed ? `, ${report.failed} will be tried again` : ''}`)
  return report
}

async function upload(deps: ServerArtDeps, base: string, name: string, file: string, signal?: AbortSignal): Promise<'up' | 'failed'> {
  const stat = await fs.stat(file).catch(() => undefined)
  if (!stat?.isFile() || stat.size === 0 || stat.size > MAX_ART_BYTES) return 'failed'
  const response = await deps.client.request('PUT', `${base}/${encodeURIComponent(name)}`, {body: createReadStream(file), contentLength: stat.size, timeoutMs: 120_000, signal})
  await collect(response.res, 64 * 1024)
  return response.status === 200 ? 'up' : 'failed'
}

async function download(deps: ServerArtDeps, base: string, dir: string, name: string, signal?: AbortSignal): Promise<'down' | 'failed'> {
  const response = await deps.client.request('GET', `${base}/${encodeURIComponent(name)}`, {timeoutMs: 120_000, signal})
  if (response.status !== 200) return void response.res.resume(), 'failed'
  const bytes = await collect(response.res, MAX_ART_BYTES)
  const ext = sniffImage(bytes)
  if (!ext || !artTypes[ext]) return 'failed'
  await fs.mkdir(dir, {recursive: true})
  const target = path.join(dir, name)
  const temp = `${target}.${randomBytes(6).toString('hex')}.part`
  try {
    await fs.writeFile(temp, bytes, {flag: 'wx'})
    await renameWithRetry(temp, target)
  } catch (error) {
    await fs.rm(temp, {force: true}).catch(() => undefined)
    throw error
  }
  // the real picture is here: the stand-in for the same item goes
  if (!isFrameArt(name)) await removeFrameArt(dir, artIdOf(name)).catch(() => undefined)
  return 'down'
}
