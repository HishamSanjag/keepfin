// Converts a video into 6-second HLS pieces on demand, with the ffmpeg process kept to what is being watched.
// Pieces are named by number, so a seek far ahead just starts a new process at the piece that is needed.
import {spawn as nodeSpawn} from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import {quietLogger, type Logger} from '../log.js'
import {QUALITIES, SEGMENT_SECONDS, type QualityId} from '../../../packages/shared/playbackPlan.js'

export type StreamSource = {
  /** Names the cache folder: item id plus the file's size and time, so a changed file is converted again. */
  key: string
  file: string
  duration: number
  height?: number
  /** The item's title, for the log. */
  title?: string
}
export type StreamLimits = {simultaneous: number; cacheBytes: number}
export type ChildLike = {
  kill(): unknown
  on(event: 'exit', listener: (code: number | null) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  stderr?: {on(event: 'data', listener: (chunk: Buffer) => void): unknown} | null
}
export type SpawnFn = (command: string, args: string[]) => ChildLike

/** Every slot is taken by other conversions and none freed up in time. */
export class StreamBusy extends Error {}
/** The piece does not exist (past the end) or the converter could not make it. */
export class StreamFailed extends Error {
  constructor(message: string, readonly missing = false) {
    super(message)
  }
}

export type StreamOptions = {
  dir: string
  ffmpeg: () => string | undefined
  limits: () => StreamLimits
  spawn?: SpawnFn
  /** No piece asked for this long: the converter stops. */
  idleMs?: number
  /** How long a request waits for a free slot, and for its piece. */
  slotWaitMs?: number
  pieceWaitMs?: number
  pollMs?: number
  /** How often a running process is checked against how far ahead of the viewer it is. */
  watchMs?: number
  logger?: Logger
}

type Session = {
  id: string
  quality: QualityId
  dir: string
  source: StreamSource
  child?: ChildLike
  startSegment: number
  /** The last piece that exists without a gap since `startSegment`. */
  frontier: number
  lastRequested: number
  failures: number
  /** Requests waiting for a piece: a session with any is not let go as idle. */
  waiting: number
  starting?: Promise<void>
  idle?: ReturnType<typeof setTimeout>
  watch?: ReturnType<typeof setInterval>
}

/** The converter stops this many pieces (about a minute) ahead of the one being watched, and starts again when more are asked for. */
const AHEAD = 10
/** A request this many pieces past the converter's progress is a seek: start there instead of waiting. */
const LOOKAHEAD = 4
const MAX_FAILURES = 3

export const segmentCount = (duration: number) => Math.max(1, Math.ceil(duration / SEGMENT_SECONDS))
export const segmentName = (n: number) => `seg-${String(n).padStart(5, '0')}.ts`

/** The whole video's playlist, made from its length alone so the player can seek before anything is converted. */
export function vodPlaylist(duration: number): string {
  const total = segmentCount(duration)
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${SEGMENT_SECONDS}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD']
  for (let n = 0; n < total; n++) {
    const length = n === total - 1 ? duration - n * SEGMENT_SECONDS : SEGMENT_SECONDS
    lines.push(`#EXTINF:${Math.max(0.1, length).toFixed(3)},`, segmentName(n))
  }
  lines.push('#EXT-X-ENDLIST')
  return lines.join('\n') + '\n'
}

/** ffmpeg arguments that write pieces from `startSegment` on: software H.264 and AAC, a key frame at every piece boundary. */
export function hlsArgs(source: StreamSource, dir: string, quality: QualityId, startSegment: number): string[] {
  const start = startSegment * SEGMENT_SECONDS
  const height = QUALITIES.find((entry) => entry.id === quality)?.height
  return [
    '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file',
    ...(start > 0 ? ['-ss', String(start)] : []),
    '-i', source.file,
    '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-map_chapters', '-1',
    '-vf', height ? `scale=-2:${height},format=yuv420p` : 'format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-profile:v', 'high',
    '-force_key_frames', `expr:gte(t,n_forced*${SEGMENT_SECONDS})`,
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2',
    '-output_ts_offset', String(start),
    '-f', 'hls', '-hls_time', String(SEGMENT_SECONDS), '-hls_list_size', '0', '-hls_segment_type', 'mpegts',
    '-hls_flags', 'temp_file', '-start_number', String(startSegment),
    '-hls_segment_filename', path.join(dir, 'seg-%05d.ts'),
    path.join(dir, 'ffmpeg.m3u8'),
  ]
}

const defaultSpawn: SpawnFn = (command, args) => nodeSpawn(command, args, {stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true})
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const exists = (file: string) => fs.stat(file).then((stat) => stat.isFile(), () => false)

export class StreamManager {
  private readonly sessions = new Map<string, Session>()
  private readonly spawn: SpawnFn
  private readonly idleMs: number
  private readonly slotWaitMs: number
  private readonly pieceWaitMs: number
  private readonly pollMs: number
  private readonly watchMs: number
  private closed = false
  private readonly log: Logger

  constructor(private readonly options: StreamOptions) {
    this.spawn = options.spawn ?? defaultSpawn
    this.log = options.logger ?? quietLogger
    this.idleMs = options.idleMs ?? 60_000
    this.slotWaitMs = options.slotWaitMs ?? 15_000
    this.pieceWaitMs = options.pieceWaitMs ?? 60_000
    this.pollMs = options.pollMs ?? 150
    this.watchMs = options.watchMs ?? 1000
  }

  /** Conversions running right now. */
  get running(): number {
    return [...this.sessions.values()].filter((session) => session.child).length
  }

  private describe(session: Session) {
    return `"${session.source.title ?? session.source.key}" at ${session.quality}`
  }

  private dirOf(source: StreamSource, quality: QualityId) {
    return path.join(this.options.dir, source.key, quality)
  }

  /** The converted piece `n` as a file, converting first when it is not there yet. Viewers of the same video and size share one process. */
  async segment(source: StreamSource, quality: QualityId, n: number): Promise<string> {
    if (!Number.isInteger(n) || n < 0 || n >= segmentCount(source.duration)) throw new StreamFailed('No such piece.', true)
    const session = this.session(source, quality)
    session.lastRequested = n
    this.touch(session)
    const file = path.join(session.dir, segmentName(n))
    const deadline = Date.now() + this.pieceWaitMs
    session.waiting++
    try {
      for (;;) {
        if (this.closed) throw new StreamFailed('The server is stopping.')
        if (await exists(file)) {
          session.failures = 0
          return file
        }
        // one start at a time per session, so requests that arrive together do not kill each other's process
        if (session.starting) {
          await session.starting.catch(() => {})
          continue
        }
        await this.advance(session)
        const alive = !!session.child
        if (!alive || n < session.startSegment || n > session.frontier + LOOKAHEAD) {
          if (session.failures >= MAX_FAILURES) throw new StreamFailed('This video could not be converted.')
          session.starting = this.start(session, n).finally(() => (session.starting = undefined))
          await session.starting
        }
        if (Date.now() > deadline) throw new StreamFailed('The conversion is taking too long.')
        await sleep(this.pollMs)
      }
    } finally {
      session.waiting--
      this.touch(session)
    }
  }

  private session(source: StreamSource, quality: QualityId): Session {
    const id = `${source.key}/${quality}`
    let session = this.sessions.get(id)
    if (!session) {
      session = {id, quality, dir: this.dirOf(source, quality), source, startSegment: 0, frontier: -1, lastRequested: 0, failures: 0, waiting: 0}
      this.sessions.set(id, session)
    }
    return session
  }

  private touch(session: Session) {
    clearTimeout(session.idle)
    session.idle = setTimeout(() => (session.waiting > 0 ? this.touch(session) : this.release(session)), this.idleMs)
    session.idle.unref?.()
  }

  /** Nobody fetched a piece for a while: the process stops and the session is forgotten (its pieces stay in the cache). */
  private release(session: Session) {
    this.stop(session)
    clearTimeout(session.idle)
    this.sessions.delete(session.id)
    void this.prune().catch(() => {})
  }

  private stop(session: Session) {
    clearInterval(session.watch)
    session.watch = undefined
    const child = session.child
    session.child = undefined
    if (child) this.log.info('play', `conversion stopped: ${this.describe(session)}`)
    child?.kill()
  }

  /** Moves `frontier` over the pieces that now exist. */
  private async advance(session: Session) {
    const start = session.startSegment
    let next = session.frontier + 1
    while (await exists(path.join(session.dir, segmentName(next)))) next++
    // another request may have moved the converter meanwhile; only an unchanged start can take the result
    if (session.startSegment === start) session.frontier = Math.max(session.frontier, next - 1)
  }

  private async start(session: Session, n: number) {
    this.stop(session)
    const ffmpeg = this.options.ffmpeg()
    if (!ffmpeg) throw new StreamFailed('The media processor is not available.')
    const waitUntil = Date.now() + this.slotWaitMs
    while (this.running >= Math.max(1, this.options.limits().simultaneous)) {
      if (this.closed || Date.now() > waitUntil) {
        this.log.warn('play', `conversion refused, the limit of ${this.options.limits().simultaneous} at once is reached: ${this.describe(session)}`)
        throw new StreamBusy('The server is busy converting other videos. Try again in a moment.')
      }
      await sleep(this.pollMs)
    }
    // The check above and the spawn below run without a pause, so two requests cannot both take the last slot.
    await fs.mkdir(session.dir, {recursive: true})
    if (this.running >= Math.max(1, this.options.limits().simultaneous) || session.child) return
    session.startSegment = n
    session.frontier = n - 1
    const child = this.spawn(ffmpeg, hlsArgs(session.source, session.dir, session.quality, n))
    session.child = child
    this.log.info('play', `conversion started: ${this.describe(session)} from piece ${n}`)
    let tail = ''
    child.stderr?.on('data', (chunk) => (tail = (tail + chunk.toString()).slice(-2000)))
    child.on('error', () => {
      if (session.child === child) session.child = undefined
      session.failures++
    })
    child.on('exit', (code) => {
      if (session.child !== child) return
      session.child = undefined
      clearInterval(session.watch)
      if (code !== 0) {
        session.failures++
        this.log.warn('play', `conversion failed (code ${code}): ${this.describe(session)}`)
      }
    })
    session.watch = setInterval(() => void this.watch(session), this.watchMs)
    session.watch.unref?.()
    void this.prune().catch(() => {})
  }

  /** Stops a process that has run far enough ahead of the viewer, so a long video is not converted in one go. */
  private async watch(session: Session) {
    if (!session.child) return
    await this.advance(session)
    if (session.child && session.frontier - session.lastRequested >= AHEAD) this.stop(session)
  }

  /** Oldest converted videos go first until the cache fits its size. Pieces being made right now are kept. */
  async prune(): Promise<void> {
    const limit = this.options.limits().cacheBytes
    const active = new Set([...this.sessions.values()].filter((session) => session.child).map((session) => session.dir))
    const folders: {dir: string; size: number; at: number}[] = []
    const keys = await fs.readdir(this.options.dir).catch(() => [] as string[])
    for (const key of keys) {
      const qualities = await fs.readdir(path.join(this.options.dir, key)).catch(() => [] as string[])
      for (const quality of qualities) {
        const dir = path.join(this.options.dir, key, quality)
        let size = 0
        let at = 0
        for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
          const stat = await fs.stat(path.join(dir, name)).catch(() => undefined)
          if (!stat?.isFile()) continue
          size += stat.size
          at = Math.max(at, stat.mtimeMs)
        }
        folders.push({dir, size, at})
      }
    }
    let total = folders.reduce((sum, folder) => sum + folder.size, 0)
    for (const folder of folders.sort((a, b) => a.at - b.at)) {
      if (total <= limit) break
      if (active.has(folder.dir)) continue
      await fs.rm(folder.dir, {recursive: true, force: true})
      await fs.rmdir(path.dirname(folder.dir)).catch(() => {})
      total -= folder.size
    }
  }

  close() {
    this.closed = true
    for (const session of [...this.sessions.values()]) {
      this.stop(session)
      clearTimeout(session.idle)
    }
    this.sessions.clear()
  }
}
