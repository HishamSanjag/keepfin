// What a server adds for browsers that cannot play a file as it is (the Keepfin Server supplies it; the desktop app has none).
import {MEDIA_SCHEME, type PrepareResult} from '../../shared/library.js'
import type {BrowserCaps} from '../../shared/playbackPlan.js'
import type {LibraryEntry} from './index.js'
import type {PlayCache} from './prepare.js'

/** Media addresses under this prefix (converted video pieces and subtitles) are answered by the BrowserPlayback, not the file resolver. */
export const HLS_PREFIX = `${MEDIA_SCHEME}://hls/`

export type BrowserPlayback = {
  /** libraryPrepare for a browser with these abilities. */
  prepare(entry: LibraryEntry, caps: BrowserCaps): Promise<PrepareResult>
  /** A keepfin-media://hls/... request. */
  respond(request: {url: string; method: string}): Promise<Response>
  close(): void
}

export type BrowserPlaybackFactory = (deps: {cache: PlayCache; ffmpeg: () => string | undefined; lookup: (id: string) => LibraryEntry | undefined}) => BrowserPlayback
