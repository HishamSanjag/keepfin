// Playing converted video (HLS): the browser's own player where it has one (Safari), else hls.js, loaded only when first needed.
export type HlsRoute = 'native' | 'hlsjs' | 'none'

/** Native HLS wins; otherwise hls.js needs Media Source Extensions. */
export function hlsRoute(env: {nativeHls: boolean; mediaSource: boolean}): HlsRoute {
  return env.nativeHls ? 'native' : env.mediaSource ? 'hlsjs' : 'none'
}

const route = (video: HTMLVideoElement): HlsRoute =>
  hlsRoute({
    nativeHls: video.canPlayType('application/vnd.apple.mpegurl') !== '',
    mediaSource: 'MediaSource' in window || 'ManagedMediaSource' in window,
  })

/** Starts `url` on `video`. Resolves with a function that stops it. A fatal problem is reported once through `onFatal`. */
export async function attachHls(video: HTMLVideoElement, url: string, onFatal: (message: string) => void): Promise<() => void> {
  const how = route(video)
  if (how === 'none') {
    onFatal('This browser cannot play converted video.')
    return () => {}
  }
  if (how === 'native') {
    video.src = url
    return () => video.removeAttribute('src')
  }
  const {default: Hls} = await import('hls.js')
  if (!Hls.isSupported()) {
    onFatal('This browser cannot play converted video.')
    return () => {}
  }
  // no worker: the page's policy only allows scripts from the page itself
  const hls = new Hls({enableWorker: false})
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (data.fatal) onFatal('The converted video stopped loading. Try again, or pick another quality.')
  })
  hls.loadSource(url)
  hls.attachMedia(video)
  return () => hls.destroy()
}
