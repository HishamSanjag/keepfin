import {memo, useEffect, useRef, useState} from 'react'
import {chapterAt, type Chapter} from './videoLogic'
import {clock} from '../../shared/core/playback'

/** The hover preview in the seek bar's `preview` slot: frame, chapter title and time. It re-renders alone. */
export const SeekPreview = memo(function SeekPreview({request, duration, chapters}: {request: (time: number, duration: number, deliver: (frame: HTMLCanvasElement | undefined) => void) => void; duration: number; chapters: Chapter[]}) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [time, setTime] = useState<number | null>(null)
  const [framed, setFramed] = useState(false)
  // media-chrome puts `mediapreviewtime` on the seek bar while the pointer is over it
  useEffect(() => {
    const range = host.current?.parentElement
    if (!range) return
    const read = () => {
      const raw = range.getAttribute('mediapreviewtime')
      setTime(raw === null || !Number.isFinite(Number(raw)) ? null : Number(raw))
    }
    const watch = new MutationObserver(read)
    watch.observe(range, {attributes: true, attributeFilter: ['mediapreviewtime']})
    read()
    return () => watch.disconnect()
  }, [])
  const second = time === null ? null : Math.floor(time)
  useEffect(() => {
    if (second === null) return
    let live = true
    request(second, duration, (frame) => {
      const target = canvas.current
      if (!live || !target) return
      if (frame) {
        target.width = frame.width
        target.height = frame.height
        target.getContext('2d')?.drawImage(frame, 0, 0)
      }
      setFramed(!!frame)
    })
    return () => {
      live = false
    }
  }, [second, duration])
  const title = time === null ? undefined : chapterAt(chapters, time)?.title
  return (
    <div slot="preview" ref={host} className="video-preview">
      <canvas ref={canvas} className="video-preview-frame" data-framed={framed || undefined} aria-hidden="true" />
      {title && <span className="video-preview-chapter">{title}</span>}
      <span className="video-preview-time">{clock(time ?? 0)}</span>
    </div>
  )
})
