// What this browser can play, told to a Keepfin Server once per session so it only converts what is needed.
import type {BrowserCaps} from '../../shared/playbackPlan'

/** `canPlay` answers for one media type string such as `video/mp4; codecs="avc1.640028"`. */
export function detectCaps(canPlay: (type: string) => boolean): BrowserCaps {
  return {
    video: {
      h264: canPlay('video/mp4; codecs="avc1.640028"'),
      hevc: canPlay('video/mp4; codecs="hvc1.1.6.L93.B0"'),
      vp9: canPlay('video/webm; codecs="vp9"'),
      av1: canPlay('video/mp4; codecs="av01.0.05M.08"'),
    },
    audio: {
      aac: canPlay('audio/mp4; codecs="mp4a.40.2"'),
      opus: canPlay('audio/webm; codecs="opus"'),
      mp3: canPlay('audio/mpeg'),
      flac: canPlay('audio/flac') || canPlay('audio/mp4; codecs="flac"'),
    },
    containers: {mp4: canPlay('video/mp4'), webm: canPlay('video/webm')},
  }
}

let known: BrowserCaps | undefined

/** The real browser's answer, asked once. */
export function browserCaps(): BrowserCaps {
  if (!known) {
    const element = document.createElement('video')
    const source = (window as {MediaSource?: {isTypeSupported(type: string): boolean}}).MediaSource
    known = detectCaps((type) => element.canPlayType(type) !== '' || (source?.isTypeSupported(type) ?? false))
  }
  return known
}
