// What the server does for a browser that cannot play a file as it is: the answer to libraryPrepare, and the /media/v1/hls/ pieces.
import {createReadStream} from 'node:fs'
import fs from 'node:fs/promises'
import {Readable} from 'node:stream'
import {extensionOf, mediaUrl, type PlayQuality, type PlaySub, type PrepareResult} from '../../../packages/shared/library.js'
import {decidePlayback, isQuality, qualityChoices, type BrowserCaps, type QualityId} from '../../../packages/shared/playbackPlan.js'
import {run} from '../../../packages/engine/engine/process.js'
import {HLS_PREFIX, type BrowserPlayback} from '../../../packages/engine/library/browserPlayback.js'
import type {LibraryEntry} from '../../../packages/engine/library/index.js'
import type {PlayCache} from '../../../packages/engine/library/prepare.js'
import {readBanner, type Probe} from '../../../packages/engine/library/probe.js'
import type {Logger} from '../log.js'
import {parseSubtitles, type EmbeddedSub} from './subtitles.js'
import {StreamBusy, StreamFailed, StreamManager, vodPlaylist, type SpawnFn, type StreamLimits, type StreamSource} from './manager.js'

export type StreamServiceOptions = {
  /** `<config>/cache/transcode`. */
  dir: string
  ffmpeg: () => string | undefined
  limits: () => StreamLimits
  cache: PlayCache
  /** The library's entry for an item id. */
  lookup: (id: string) => LibraryEntry | undefined
  spawn?: SpawnFn
  logger?: Logger
}

type Described = {key: string; probe: Probe; subs: EmbeddedSub[]}

const idPattern = /^[A-Za-z0-9_-]{1,100}$/
const hlsUrl = (id: string, rest: string) => `${HLS_PREFIX}${encodeURIComponent(id)}/${rest}`
const headers = (type: string, extra: Record<string, string> = {}) => ({'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...extra})
const plain = (status: number, extra: Record<string, string> = {}) => new Response(null, {status, headers: extra})

export class StreamService implements BrowserPlayback {
  readonly manager: StreamManager
  private readonly described = new Map<string, Promise<Described | undefined>>()
  private readonly vtt = new Map<string, string>()

  constructor(private readonly options: StreamServiceOptions) {
    this.manager = new StreamManager({dir: options.dir, ffmpeg: options.ffmpeg, limits: options.limits, spawn: options.spawn, logger: options.logger})
    void this.manager.prune().catch(() => {})
  }

  close() {
    this.manager.close()
  }

  /** The file's streams, read once per version of the file. */
  private describe(entry: LibraryEntry, size: number, mtimeMs: number): Promise<Described | undefined> {
    const key = `${entry.id}-${size}-${Math.round(mtimeMs)}`
    let known = this.described.get(key)
    if (!known) {
      known = readBanner(this.options.ffmpeg(), entry.path).then((read) => (read ? {key, probe: read.probe, subs: parseSubtitles(read.banner)} : undefined))
      if (this.described.size > 200) this.described.clear()
      this.described.set(key, known)
    }
    return known
  }

  /** The answer to libraryPrepare for a browser with these abilities. */
  async prepare(entry: LibraryEntry, caps: BrowserCaps): Promise<PrepareResult> {
    if (entry.kind === 'image') return {url: mediaUrl('item', entry.id), remuxed: false}
    if (entry.kind !== 'video' && entry.kind !== 'audio') return {unsupported: true, reason: 'This kind of file cannot be played.'}
    const stat = await fs.stat(entry.path).catch(() => undefined)
    if (!stat?.isFile()) return {unsupported: true, reason: 'The file is no longer at its saved location.'}
    if (!this.options.ffmpeg()) return this.options.cache.prepare(entry)
    const info = await this.describe(entry, stat.size, stat.mtimeMs)
    if (!info) return {unsupported: true, reason: 'This file could not be read.'}
    const video = info.probe.video?.codec
    const audio = info.probe.audio[0]?.codec
    const decision = decidePlayback({ext: extensionOf(entry.path), video, audio}, caps)
    const streams = {video, audio}
    if (decision.kind === 'unsupported') return {unsupported: true, reason: decision.reason}
    const duration = info.probe.duration
    const sorry = (what: string) => ({unsupported: true as const, reason: `${what} could not be converted for this browser. Download it to play it elsewhere.`})

    if (!video) {
      // sound: played as it is, repackaged, or converted once into an AAC file
      if (decision.kind === 'direct') return {url: mediaUrl('item', entry.id), remuxed: false, ...streams}
      if (decision.kind === 'remux') {
        const made = await this.options.cache.prepareFor(entry, {...decision, ...streams})
        if (!('unsupported' in made)) return made
      }
      const made = await this.options.cache.prepareFor(entry, {kind: 'aac', audio})
      return 'unsupported' in made ? sorry('The sound in this file') : made
    }

    let main: Extract<PrepareResult, {url: string}> | undefined
    if (decision.kind === 'direct') main = {url: mediaUrl('item', entry.id), remuxed: false, ...streams}
    else if (decision.kind === 'remux') {
      const made = await this.options.cache.prepareFor(entry, {...decision, ...streams})
      if ('url' in made) main = made
    }
    const canConvert = !!duration && duration > 0
    if (!canConvert) return main ?? sorry('This video')

    const qualities: PlayQuality[] = qualityChoices(info.probe.video?.height).map((choice) =>
      choice.id === 'original' && main ? {...choice, url: main.url, hls: false} : {...choice, url: hlsUrl(entry.id, `${choice.id}/index.m3u8`), hls: true},
    )
    const first = qualities[0]
    const subs: PlaySub[] = info.subs.filter((sub) => sub.text).map((sub) => ({label: sub.label, url: hlsUrl(entry.id, `sub/${sub.index}.vtt`)}))
    const skippedSubs = info.subs.filter((sub) => !sub.text).length
    const base = main ?? {url: first.url, remuxed: false, ...streams}
    return {...base, ...(first.hls ? {hls: first.url} : {}), qualities, ...(subs.length ? {subs} : {}), ...(skippedSubs ? {skippedSubs} : {})}
  }
  /** keepfin-media://hls/<id>/<quality>/index.m3u8, .../<quality>/seg-00000.ts, or .../sub/<n>.vtt. */
  async respond(request: {url: string; method: string}): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, {Allow: 'GET, HEAD'})
    let parts: string[]
    try {
      parts = new URL(request.url).pathname.split('/').filter(Boolean).map(decodeURIComponent)
    } catch {
      return plain(404)
    }
    const [id, second, third] = parts
    if (!id || !idPattern.test(id) || parts.length < 2 || parts.length > 3) return plain(404)
    const entry = this.options.lookup(id)
    const stat = entry && (entry.kind === 'video' || entry.kind === 'audio') ? await fs.stat(entry.path).catch(() => undefined) : undefined
    if (!entry || !stat?.isFile()) return plain(404)
    const info = await this.describe(entry, stat.size, stat.mtimeMs)
    if (!info) return plain(404)

    if (second === 'sub') return this.subtitle(request, entry, info, third)
    if (!isQuality(second) || !third) return plain(404)
    const duration = info.probe.duration
    if (!info.probe.video || !duration) return plain(404)
    const source: StreamSource = {key: info.key, file: entry.path, duration, height: info.probe.video.height, title: entry.title}
    if (third === 'index.m3u8') {
      const body = vodPlaylist(duration)
      return new Response(request.method === 'HEAD' ? null : body, {status: 200, headers: headers('application/vnd.apple.mpegurl', {'Content-Length': String(Buffer.byteLength(body))})})
    }
    const piece = /^seg-(\d{5})\.ts$/.exec(third)
    if (!piece) return plain(404)
    try {
      const file = await this.manager.segment(source, second as QualityId, Number(piece[1]))
      const size = (await fs.stat(file)).size
      if (request.method === 'HEAD') return new Response(null, {status: 200, headers: headers('video/mp2t', {'Content-Length': String(size)})})
      return new Response(Readable.toWeb(createReadStream(file)) as unknown as ReadableStream, {status: 200, headers: headers('video/mp2t', {'Content-Length': String(size)})})
    } catch (error) {
      if (error instanceof StreamBusy) return plain(503, {'Retry-After': '5'})
      if (error instanceof StreamFailed && error.missing) return plain(404)
      return plain(500)
    }
  }

  private async subtitle(request: {method: string}, entry: LibraryEntry, info: Described, name: string | undefined): Promise<Response> {
    const match = name && /^(\d{1,3})\.vtt$/.exec(name)
    const track = match ? info.subs[Number(match[1])] : undefined
    const ffmpeg = this.options.ffmpeg()
    if (!track?.text || !ffmpeg) return plain(404)
    const key = `${info.key}/${track.index}`
    let text = this.vtt.get(key)
    if (text === undefined) {
      const result = await run(ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file', '-i', entry.path, '-map', `0:s:${track.index}`, '-f', 'webvtt', 'pipe:1'], {
        collectStdout: true,
        maxStdout: 5_000_000,
        timeoutMs: 60_000,
        lowPriority: true,
      }).catch(() => undefined)
      if (!result || result.code !== 0 || !result.stdout) return plain(404)
      text = result.stdout
      if (this.vtt.size > 50) this.vtt.clear()
      this.vtt.set(key, text)
    }
    const body = Buffer.from(text, 'utf8')
    return new Response(request.method === 'HEAD' ? null : body, {status: 200, headers: headers('text/vtt; charset=utf-8', {'Content-Length': String(body.length)})})
  }
}
