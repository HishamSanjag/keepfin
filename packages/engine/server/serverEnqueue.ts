// Downloads a connected computer hands to its Keepfin Server instead of making itself (spec 3): a single link, or each selected entry of
// a collection. The server's protocol takes one link per request, so a collection goes as one request per entry, each with a request id of
// its own written to disk before it is sent: a lost answer never queues a link twice, and a collection is not one all-or-nothing request.
// What stays on this computer: a collection that is kept in sync (its record lives in this library), and a song's own video (not a song).
import {validateUrl, type Request} from '../../shared/contracts.js'
import {presetFormat} from '../../shared/policy.js'
import type {ServerDownload} from './serverJobs.js'

export interface ServerEnqueueDeps {
  /** Sends the downloads when the server is reachable and the person did not choose this computer; false: nothing was sent. */
  send(downloads: ServerDownload[], downloadHere: boolean): Promise<boolean>
  downloadHere: boolean
  /** The person's own saved defaults, when they have any (a member of a server). */
  defaults?: {options?: unknown; defaultPreset?: string}
  defaultPreset: string
}

/** True when the server took the request; false: the caller downloads here. */
export async function sendToServer(request: Request, deps: ServerEnqueueDeps): Promise<boolean> {
  const downloads = downloadsOf(request, deps)
  return downloads ? deps.send(downloads, deps.downloadHere) : false
}

function downloadsOf(request: Request, deps: ServerEnqueueDeps): ServerDownload[] | undefined {
  const options = request.options ?? deps.defaults?.options
  if (request.op === 'enqueue') {
    const format = request.format
    // a video link's own video has no song to look it up for
    if (request.videoId && format?.type !== 'audio') return undefined
    return [{url: String(request.url), format, options, space: request.space, ...(request.videoId ? {musicVideo: true} : {}), ...(request.joinPlaylist ? {joinPlaylist: request.joinPlaylist} : {})}]
  }
  if (request.op === 'enqueueDiscovered') {
    if (request.keepInSync || !Array.isArray(request.urls) || !request.urls.length) return undefined
    let urls: string[]
    try {
      urls = [...new Set(request.urls.map((url) => validateUrl(url)))]
    } catch {
      return undefined // the queue here says what is wrong with the selection
    }
    const format = presetFormat(request.preset ?? deps.defaults?.defaultPreset ?? deps.defaultPreset)
    return urls.map((url) => ({url, format, options, space: request.space, ...(request.findVideo ? {musicVideo: true} : {}), ...(request.joinPlaylist ? {joinPlaylist: request.joinPlaylist} : {})}))
  }
  return undefined
}
