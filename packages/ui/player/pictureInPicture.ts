// Picture-in-picture: the app keeps showing the video (as the small player) and takes it back when the window goes.
import {useEffect, useRef, type RefObject} from 'react'
import {toast} from '../toasts'
import {expandVideo, minimizeVideo, setVideoPip} from './play'

/** Follows the video's picture-in-picture events; returns the toggle for the buttons. [shown] is the element's presence (it can be replaced). */
export function usePictureInPicture(ref: RefObject<HTMLVideoElement | null>, miniRef: RefObject<boolean>, shown: boolean) {
  const cameFrom = useRef<'full' | 'mini'>('full')
  useEffect(() => {
    const video = ref.current
    if (!video) return
    const entered = () => {
      cameFrom.current = miniRef.current ? 'mini' : 'full'
      setVideoPip(true)
      minimizeVideo()
    }
    const left = () => {
      setVideoPip(false)
      // closing the window pauses the video and leaves it small; "Back to tab" carries on playing where it came from
      if (!video.paused && cameFrom.current === 'full') expandVideo()
    }
    video.addEventListener('enterpictureinpicture', entered)
    video.addEventListener('leavepictureinpicture', left)
    return () => {
      video.removeEventListener('enterpictureinpicture', entered)
      video.removeEventListener('leavepictureinpicture', left)
    }
  }, [shown])
  return () => {
    const video = ref.current
    if (!video) return
    if (document.pictureInPictureElement === video) void document.exitPictureInPicture().catch(() => {})
    else void video.requestPictureInPicture?.().catch(() => toast({tone: 'info', message: 'Picture-in-picture isn’t available for this video.'}))
  }
}
