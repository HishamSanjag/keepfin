import {toast} from '../toasts'
import {clock} from '../../shared/core/playback'

// The picture as it is now (with the adjustments) saved as a PNG to the downloads folder; copying to the clipboard is offered.
export async function saveFrame(video: HTMLVideoElement | null, title: string | undefined, adjust: {brightness: number; contrast: number; saturation: number}) {
  if (!video || !video.videoWidth) return
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const g = canvas.getContext('2d')
  if (!g) return
  g.filter = `brightness(${adjust.brightness}%) contrast(${adjust.contrast}%) saturate(${adjust.saturation}%)`
  g.drawImage(video, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return toast({tone: 'error', message: 'Couldn’t capture this frame.'})
  const name = `${(title || 'frame').replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${clock(video.currentTime).replace(/:/g, '-')}.png`
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 4000)
  // the clipboard is only written when asked (as on the phone)
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({'image/png': blob})])
      toast({tone: 'success', message: 'Frame copied'})
    } catch {
      toast({tone: 'error', message: 'Couldn’t copy the frame. It is still saved in your downloads folder.'})
    }
  }
  toast({tone: 'success', message: 'Frame saved to your downloads folder', action: {label: 'Copy image', run: () => void copy()}})
}
