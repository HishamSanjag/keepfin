// How one file plays in one browser: straight from the file, repackaged without re-encoding, or converted.
// Pure and used by the Keepfin Server only for now; the phone has its own player, so if it ever needs the same decision it moves to core/.

export type BrowserCaps = {
  video: {h264: boolean; hevc: boolean; vp9: boolean; av1: boolean}
  audio: {aac: boolean; opus: boolean; mp3: boolean; flac: boolean}
  containers: {mp4: boolean; webm: boolean}
}

export type Decision =
  | {kind: 'direct'}
  | {kind: 'remux'; target: 'mp4' | 'webm'}
  /** `video`: converted live into HLS pieces. `audio`: a sound-only file converted once to AAC. */
  | {kind: 'transcode'; part: 'video' | 'audio'}
  | {kind: 'unsupported'; reason: string}

export type StreamFacts = {ext: string; video?: string; audio?: string}

export type QualityId = 'original' | '1080' | '720' | '480'
export const QUALITIES: {id: QualityId; label: string; height?: number}[] = [
  {id: 'original', label: 'Original'},
  {id: '1080', label: '1080p', height: 1080},
  {id: '720', label: '720p', height: 720},
  {id: '480', label: '480p', height: 480},
]
export const isQuality = (value: unknown): value is QualityId => QUALITIES.some((quality) => quality.id === value)

const bool = (value: unknown): value is boolean => typeof value === 'boolean'
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** What a browser reported, checked field by field; anything else is undefined (the server then plays as it always did). */
export function parseCaps(value: unknown): BrowserCaps | undefined {
  if (!record(value) || !record(value.video) || !record(value.audio) || !record(value.containers)) return
  const {video, audio, containers} = value
  const fields = [video.h264, video.hevc, video.vp9, video.av1, audio.aac, audio.opus, audio.mp3, audio.flac, containers.mp4, containers.webm]
  if (!fields.every(bool)) return
  return {
    video: {h264: video.h264 as boolean, hevc: video.hevc as boolean, vp9: video.vp9 as boolean, av1: video.av1 as boolean},
    audio: {aac: audio.aac as boolean, opus: audio.opus as boolean, mp3: audio.mp3 as boolean, flac: audio.flac as boolean},
    containers: {mp4: containers.mp4 as boolean, webm: containers.webm as boolean},
  }
}

const mp4Containers = new Set(['mp4', 'm4v', 'mov', 'm4a'])
const soundFiles = new Set(['mp3', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav'])

const videoPlays = (codec: string, caps: BrowserCaps) =>
  codec === 'h264' ? caps.video.h264 : codec === 'hevc' ? caps.video.hevc : codec === 'vp9' ? caps.video.vp9 : codec === 'av1' ? caps.video.av1 : codec === 'vp8' ? caps.containers.webm : false
const audioPlays = (codec: string, caps: BrowserCaps) =>
  codec === 'aac' ? caps.audio.aac : codec === 'mp3' ? caps.audio.mp3 : codec === 'opus' ? caps.audio.opus : codec === 'flac' ? caps.audio.flac : codec === 'vorbis' ? caps.containers.webm : codec.startsWith('pcm_')

const webmVideo = new Set(['vp9', 'vp8', 'av1'])
const webmAudio = new Set(['opus', 'vorbis'])
const mp4Video = new Set(['h264', 'hevc', 'av1', 'vp9'])
const mp4Audio = new Set(['aac', 'mp3', 'opus', 'flac'])

/** Direct play, then a lossless repackage, then a conversion. `facts` come from probing the file. */
export function decidePlayback(facts: StreamFacts, caps: BrowserCaps): Decision {
  const {ext, video, audio} = facts
  if (!video && !audio) return {kind: 'unsupported', reason: 'This file has no audio or video that can be played.'}
  const streamsPlay = (!video || videoPlays(video, caps)) && (!audio || audioPlays(audio, caps))
  if (streamsPlay) {
    const container = mp4Containers.has(ext) ? caps.containers.mp4 : ext === 'webm' ? caps.containers.webm : soundFiles.has(ext)
    if (container) return {kind: 'direct'}
    if ((!video || webmVideo.has(video)) && (!audio || webmAudio.has(audio)) && caps.containers.webm) return {kind: 'remux', target: 'webm'}
    if ((!video || mp4Video.has(video)) && (!audio || mp4Audio.has(audio)) && caps.containers.mp4) return {kind: 'remux', target: 'mp4'}
  }
  return {kind: 'transcode', part: video ? 'video' : 'audio'}
}

/** The picture sizes a viewer can choose: the original, and the lower ones (all of them when the height is unknown). */
export function qualityChoices(height?: number): {id: QualityId; label: string}[] {
  return QUALITIES.filter((quality) => quality.height === undefined || !height || quality.height < height).map(({id, label}) => ({id, label}))
}

/** The segment length of converted video, in seconds; the playlist and the converter must agree on it. */
export const SEGMENT_SECONDS = 6
