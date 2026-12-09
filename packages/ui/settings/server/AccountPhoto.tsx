// Settings › Account: the profile photo. The browser crops it to a square and shrinks it to 256 px before it is sent.
import {useRef, useState} from 'react'
import {api, refreshMe, useMe} from '../../server'
import {PersonAvatar} from '../../shell/PersonAvatar'
import {Button, InlineAlert} from '../../ui/controls'
import {SettingCard} from '../../ui/SettingCard'

const SIZE = 256

const UNREADABLE = 'This picture could not be read. Try another one.'

async function squarePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(UNREADABLE)
  })
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  bitmap.close()
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86))
  // Safari has no WebP encoder: JPEG then
  const webp = await encode('image/webp')
  const blob = webp?.type === 'image/webp' ? webp : await encode('image/jpeg')
  if (!blob) throw new Error(UNREADABLE)
  return blob
}

export function AccountPhoto() {
  const me = useMe()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      refreshMe()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCard icon="camera" title="Photo" description="Shown on your account menu and to the people on this server.">
      <div className="account-photo">
        <PersonAvatar person={me} size={64} />
        <div className="account-photo-actions">
          <Button loading={busy} onClick={() => input.current?.click()}>
            {me?.photo ? 'Change photo' : 'Choose photo'}
          </Button>
          {!!me?.photo && (
            <Button disabled={busy} onClick={() => void run(() => api.removePhoto())}>
              Remove
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void run(async () => api.setPhoto(await squarePhoto(file)))
          }}
        />
      </div>
      {error && <InlineAlert>{error}</InlineAlert>}
    </SettingCard>
  )
}
