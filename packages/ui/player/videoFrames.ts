// Frame-accurate time for the video player: frame rate, "mm:ss.ff" and "go to time". Pure: no DOM, no React.

export const DEFAULT_FPS = 30
const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]

/** The frame rate worth trusting: a stored one in 1–240, else 30. */
export const usableFps = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 240 ? value : DEFAULT_FPS)

/** A frame rate from the gap between two shown frames (seconds), snapped to a common rate when within 3 %; undefined when the gap is no use. */
export function fpsFromFrameGap(gap: number): number | undefined {
  if (!Number.isFinite(gap) || gap <= 0.003 || gap > 0.5) return undefined
  const fps = 1 / gap
  const near = [...common].sort((x, y) => Math.abs(x - fps) - Math.abs(y - fps))[0]
  if (Math.abs(near - fps) / near >= 0.03) return Math.round(fps * 100) / 100
  return near
}

const two = (n: number) => String(n).padStart(2, '0')

/** "01:24.18" (or "1:02:03.15" from an hour on): minutes, seconds and the frame within the second. */
export function formatFrameTime(seconds: number, fps: number): string {
  const time = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const whole = Math.floor(time)
  const frame = Math.min(Math.ceil(fps) - 1, Math.floor((time - whole) * fps + 0.05))
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  return `${h ? `${h}:${two(m)}` : two(m)}:${two(s)}.${two(frame)}`
}

/** "75", "1:02", "1:02.15" or "1:02:03.15" to seconds; the part after the dot counts frames. Undefined when it is not a time. */
export function parseTime(text: string, fps: number): number | undefined {
  const match = /^(\d+(?::\d{1,2}){0,2})(?:\.(\d{1,3}))?$/.exec(text.trim())
  if (!match) return undefined
  const parts = match[1].split(':').map(Number)
  if (parts.slice(1).some((part) => part > 59)) return undefined
  const seconds = parts.reduce((total, part) => total * 60 + part, 0)
  const frames = match[2] === undefined ? 0 : Number(match[2])
  if (frames >= Math.ceil(fps)) return undefined
  return seconds + frames / fps
}

/** The time one frame away from `time`, kept on the frame grid and a hair inside the frame so the picture shown is that frame's. */
export function stepFrame(time: number, dir: 1 | -1, fps: number): number {
  const index = Math.round(time * fps) + dir
  return Math.max(0, index / fps + 0.0005)
}

export type Loop = {a?: number; b?: number}

/** Sets loop point A or B at `now`: a new A starts over; B must come after A. Undefined when B is not after A. */
export function setLoopPoint(loop: Loop, which: 'a' | 'b', now: number): Loop | undefined {
  if (which === 'a') return loop.b !== undefined && now >= loop.b ? {a: now} : {...loop, a: now}
  if (loop.a === undefined || now <= loop.a + 0.1) return undefined
  return {a: loop.a, b: now}
}

/** Speed kept in 0.25–3× on a 0.05 grid. */
export const fineRate = (value: number): number => Math.round(Math.min(3, Math.max(0.25, Number.isFinite(value) ? value : 1)) * 20) / 20
