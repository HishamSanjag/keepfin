// Subtitle tracks inside a media file, read from ffmpeg's report of it. Text tracks can be shown in a browser (converted to WebVTT); pictures cannot.
export type EmbeddedSub = {
  /** The track's place among the file's subtitle tracks (ffmpeg's `0:s:<index>`). */
  index: number
  label: string
  text: boolean
}

const textCodecs = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text', 'subviewer', 'subviewer1', 'microdvd', 'jacosub', 'sami', 'realtext', 'stl', 'vplayer'])

function languageName(code: string): string | undefined {
  try {
    const name = new Intl.DisplayNames(['en'], {type: 'language'}).of(code)
    return name && name !== code ? name : undefined
  } catch {
    return undefined
  }
}

export function parseSubtitles(banner: string): EmbeddedSub[] {
  const found: EmbeddedSub[] = []
  const lines = banner.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const match = /^\s*Stream #\d+:\d+(?:\[[^\]]*\])?(?:\((\w+)\))?: Subtitle: ([\w-]+)/.exec(lines[i])
    if (!match) continue
    let title = ''
    for (let j = i + 1; j < lines.length && j <= i + 6; j++) {
      const named = /^\s+title\s+:\s?(.*)$/.exec(lines[j])
      if (named) {
        title = named[1].trim()
        break
      }
      if (/^\s*Stream #/.test(lines[j])) break
    }
    const index = found.length
    const language = match[1] && match[1] !== 'und' ? languageName(match[1]) : undefined
    found.push({index, label: title || language || `Subtitles ${index + 1}`, text: textCodecs.has(match[2].toLowerCase())})
  }
  return found
}
