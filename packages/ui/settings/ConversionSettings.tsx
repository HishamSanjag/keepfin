// Settings › Library & playback › Playback, owner only on a Keepfin Server: how much converting for browsers the server does at once, and the space it may use.
import {useEffect, useState} from 'react'
import {serverMode} from '../bridge'
import {api, isOwner, useMe, type PlaybackLimits} from '../server'
import {toast} from '../toasts'
import {Select} from '../ui/controls'
import {SettingCard} from '../ui/SettingCard'

const counts = [1, 2, 3, 4, 6, 8]
const sizes = [5, 10, 20, 50, 100, 250, 500, 1000]
/** The usual choices, plus whatever is set now (it may come from the server's environment). */
const choices = (list: number[], now: number, unit: (n: number) => string) =>
  [...new Set([...list, now])].sort((a, b) => a - b).map((n) => ({value: String(n), label: unit(n)}))

export function ConversionSettings() {
  const me = useMe()
  const [limits, setLimits] = useState<PlaybackLimits>()
  const owner = serverMode && isOwner(me)
  useEffect(() => {
    if (owner) void api.playback().then(setLimits, () => {})
  }, [owner])
  if (!owner) return null
  const save = (patch: Partial<PlaybackLimits>) =>
    void api.setPlayback(patch).then(setLimits, (error) => toast({tone: 'error', message: error instanceof Error ? error.message : 'The server could not save that.'}))
  return (
    <>
      <SettingCard
        anchor="conversions"
        icon="video"
        title="Simultaneous conversions"
        description="Some videos have to be converted before a browser can play them. This is how many the server converts at the same time. More is faster for several viewers and uses more of the server’s processor."
        control={
          <Select
            label="Simultaneous conversions"
            value={String(limits?.simultaneous ?? 2)}
            disabled={!limits}
            onChange={(value) => save({simultaneous: Number(value)})}
            options={choices(counts, limits?.simultaneous ?? 2, (n) => String(n))}
          />
        }
      />
      <SettingCard
        anchor="conversion-cache"
        icon="folder"
        title="Conversion cache size"
        description="Converted video is kept for a while so playing it again or skipping around is quick. When the cache is full, the oldest is removed. It never touches your files."
        control={
          <Select
            label="Conversion cache size"
            value={String(limits?.cacheGb ?? 10)}
            disabled={!limits}
            onChange={(value) => save({cacheGb: Number(value)})}
            options={choices(sizes, limits?.cacheGb ?? 10, (n) => `${n} GB`)}
          />
        }
      />
    </>
  )
}
