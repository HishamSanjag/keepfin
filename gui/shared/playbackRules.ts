// The playback rules both the library index and a person's own state follow: when a play counts, resume points, watched.
export type PlaybackFields = {plays?: number; lastPlayedAt?: number; position?: number; watched?: boolean}

export type PlaybackInput = {position?: unknown; finished?: unknown; at: number; kind?: string; duration?: number}

/** Applies one playback report to `fields`; `counted` is whether this play already counted, and the new value is returned. */
export function applyPlayback(fields: PlaybackFields, input: PlaybackInput, counted: boolean): boolean {
  const position = typeof input.position === 'number' && Number.isFinite(input.position) ? Math.max(0, input.position) : 0
  const done = input.finished === true
  if (position < 5 && !done) counted = false
  if ((done || position >= 30) && !counted) {
    fields.plays = (fields.plays ?? 0) + 1
    counted = true
  }
  fields.lastPlayedAt = input.at
  if (done) {
    fields.position = undefined
    if (input.kind === 'video') fields.watched = true
  } else {
    fields.position = Math.round(position * 10) / 10
    if (input.kind === 'video' && input.duration && position / input.duration >= 0.92) fields.watched = true
  }
  return done ? false : counted
}
