// The owner's two conversion limits. The environment gives the defaults; what the owner saves in Settings wins.
import path from 'node:path'
import {readJson, writeJsonAtomic} from '../files.js'
import type {StreamLimits} from './manager.js'

export type PlaybackSettings = {simultaneous: number; cacheGb: number}

export const LIMITS = {simultaneous: {min: 1, max: 16}, cacheGb: {min: 1, max: 2000}}

const whole = (value: unknown, range: {min: number; max: number}) => typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max
const fromEnv = (text: string | undefined, fallback: number, range: {min: number; max: number}) => {
  const value = Number(text)
  return text !== undefined && whole(value, range) ? value : fallback
}

export class PlaybackStore {
  private saved: Partial<PlaybackSettings>

  constructor(
    private readonly dir: string,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    const stored = readJson<Partial<PlaybackSettings>>(this.file(), {})
    this.saved = {
      ...(whole(stored.simultaneous, LIMITS.simultaneous) ? {simultaneous: stored.simultaneous} : {}),
      ...(whole(stored.cacheGb, LIMITS.cacheGb) ? {cacheGb: stored.cacheGb} : {}),
    }
  }

  private file() {
    return path.join(this.dir, 'playback.json')
  }

  get(): PlaybackSettings {
    return {
      simultaneous: this.saved.simultaneous ?? fromEnv(this.env.KEEPFIN_TRANSCODES, 2, LIMITS.simultaneous),
      cacheGb: this.saved.cacheGb ?? fromEnv(this.env.KEEPFIN_TRANSCODE_CACHE_GB, 10, LIMITS.cacheGb),
    }
  }

  /** Throws a message to show when a value is out of range. */
  set(patch: Record<string, unknown>) {
    const next = {...this.saved}
    if (patch.simultaneous !== undefined) {
      if (!whole(patch.simultaneous, LIMITS.simultaneous)) throw new Error(`Simultaneous conversions must be a whole number from ${LIMITS.simultaneous.min} to ${LIMITS.simultaneous.max}.`)
      next.simultaneous = patch.simultaneous as number
    }
    if (patch.cacheGb !== undefined) {
      if (!whole(patch.cacheGb, LIMITS.cacheGb)) throw new Error(`The conversion cache size must be a whole number of gigabytes from ${LIMITS.cacheGb.min} to ${LIMITS.cacheGb.max}.`)
      next.cacheGb = patch.cacheGb as number
    }
    writeJsonAtomic(this.file(), next)
    this.saved = next
  }

  limits = (): StreamLimits => {
    const {simultaneous, cacheGb} = this.get()
    return {simultaneous, cacheBytes: cacheGb * 1024 ** 3}
  }
}
