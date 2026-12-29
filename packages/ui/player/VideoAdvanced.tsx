// Advanced controls of the video player: frame controls shown while paused, and the Advanced panel (fine speed,
// A–B loop, save this frame, go to a time). The player owns the video and the state; this file only draws and decides.
import {shortcut} from '../platformWords'
import {useEffect, useRef, useState} from 'react'
import {clock} from '../../shared/core/playback'
import {Button, IconButton} from '../ui/controls'
import {fineRate, formatFrameTime, fpsFromFrameGap, parseTime, setLoopPoint, usableFps, type Loop} from './videoFrames'

type FrameVideo = HTMLVideoElement & {requestVideoFrameCallback?: (cb: (now: number, meta: {mediaTime: number; presentedFrames: number}) => void) => number; cancelVideoFrameCallback?: (id: number) => void}

/** The video's frame rate: measured from two consecutive shown frames while it plays, else 30. */
export function useFps(video: React.RefObject<HTMLVideoElement | null>, playing: boolean) {
  const [fps, setFps] = useState(30)
  useEffect(() => {
    const el = video.current as FrameVideo | null
    if (!el?.requestVideoFrameCallback || !playing) return
    let handle = 0
    let last: {mediaTime: number; presentedFrames: number} | undefined
    const tick = (_now: number, meta: {mediaTime: number; presentedFrames: number}) => {
      if (last && meta.presentedFrames - last.presentedFrames === 1) {
        const found = fpsFromFrameGap(meta.mediaTime - last.mediaTime)
        if (found) return setFps(usableFps(found))
      }
      last = meta
      handle = el.requestVideoFrameCallback!(tick)
    }
    handle = el.requestVideoFrameCallback(tick)
    return () => el.cancelVideoFrameCallback?.(handle)
  }, [video, playing])
  return fps
}

/** Frame back, the time with frames, frame forward; chapter jumps when the video has chapters. */
export function FrameControls({position, fps, chapters, onFrame, onChapter}: {position: number; fps: number; chapters: boolean; onFrame: (dir: 1 | -1) => void; onChapter: (dir: 1 | -1) => void}) {
  return (
    <div className="frame-controls" role="group" aria-label="Frame controls">
      {chapters && <IconButton icon="skipPrev" size="sm" label={`Previous chapter (${shortcut('←')})`} onClick={() => onChapter(-1)} />}
      <IconButton icon="chevronLeft" size="sm" label="Frame back (,)" onClick={() => onFrame(-1)} />
      <output className="frame-time" aria-label="Time with frames">{formatFrameTime(position, fps)}</output>
      <IconButton icon="chevronRight" size="sm" label="Frame forward (.)" onClick={() => onFrame(1)} />
      {chapters && <IconButton icon="skipNext" size="sm" label={`Next chapter (${shortcut('→')})`} onClick={() => onChapter(1)} />}
    </div>
  )
}

const presets = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

export function AdvancedPanel({rate, onRate, loop, onLoop, position, fps, onSeek, onSaveFrame, onFrameByFrame, onClose}: {rate: number; onRate: (value: number) => void; loop: Loop; onLoop: (next: Loop) => void; position: () => number; fps: number; onSeek: (time: number) => void; onSaveFrame: () => void; onFrameByFrame: () => void; onClose: () => void}) {
  const [goto, setGoto] = useState('')
  const [bad, setBad] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const go = () => {
    const time = parseTime(goto, fps)
    setBad(time === undefined)
    if (time === undefined) return field.current?.focus()
    onSeek(time)
    setGoto('')
  }
  const point = (which: 'a' | 'b') => {
    const next = setLoopPoint(loop, which, position())
    if (next) onLoop(next)
  }
  return (
    <div className="adjust-panel advanced-panel" role="group" aria-label="Advanced controls">
      <label>
        <span>Speed</span>
        <input type="range" className="range" min={0.25} max={3} step={0.05} value={rate} style={{['--fill' as string]: `${((rate - 0.25) / 2.75) * 100}%`}} aria-valuetext={`${rate}×`} onChange={(event) => onRate(fineRate(Number(event.target.value)))} />
        <span className="tabular">{rate.toFixed(2)}×</span>
      </label>
      <div className="adv-presets" role="group" aria-label="Speed presets">
        {presets.map((value) => (
          <button key={value} type="button" className={Math.abs(rate - value) < 0.001 ? 'is-sel' : undefined} aria-pressed={Math.abs(rate - value) < 0.001} onClick={() => onRate(value)}>
            {value}×
          </button>
        ))}
      </div>
      <div className="adv-line">
        <span>Loop A–B</span>
        <span className="adv-buttons">
          <Button size="sm" onClick={() => point('a')}>{loop.a === undefined ? 'Set A ([)' : `A ${clock(loop.a)}`}</Button>
          <Button size="sm" disabled={loop.a === undefined} onClick={() => point('b')}>{loop.b === undefined ? 'Set B (])' : `B ${clock(loop.b)}`}</Button>
          <Button size="sm" variant="ghost" disabled={loop.a === undefined} onClick={() => onLoop({})}>Clear</Button>
        </span>
      </div>
      <div className="adv-line">
        <span>This frame</span>
        <span className="adv-buttons">
          <Button size="sm" onClick={onFrameByFrame}>Frame by frame (, .)</Button>
          <Button size="sm" icon="camera" onClick={onSaveFrame}>Save this frame</Button>
        </span>
      </div>
      <form className="adv-line" onSubmit={(event) => (event.preventDefault(), go())}>
        <label htmlFor="adv-goto">Go to time</label>
        <span className="adv-buttons">
          <input id="adv-goto" ref={field} className="input adv-goto" inputMode="decimal" placeholder="1:02.15" value={goto} aria-invalid={bad} onChange={(event) => (setGoto(event.target.value), setBad(false))} />
          <Button size="sm" type="submit">Go</Button>
        </span>
        {bad && <span className="adv-error" role="alert">Use mm:ss, h:mm:ss or add .frame (for example 1:02.15)</span>}
      </form>
      <div className="adjust-actions">
        <Button size="sm" onClick={onClose}>Done</Button>
      </div>
    </div>
  )
}
