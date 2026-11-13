import {formatBytes} from '../format'
import {Icon} from '../ui/Icon'
import {uploader, useUploads} from './store'
import type {UploadItem} from './uploader'

const percent = (item: UploadItem) => (item.size ? Math.min(100, Math.floor((item.sent / item.size) * 100)) : 100)

function status(item: UploadItem): string {
  if (item.state === 'waiting') return 'Waiting'
  if (item.state === 'resuming') return 'Connection lost, trying again'
  if (item.state === 'failed') return item.error ?? 'Could not be uploaded'
  if (item.state === 'cancelled') return 'Cancelled'
  if (item.state === 'done') return item.error ?? (item.skipped ? 'Already in this space' : 'Added')
  return `${percent(item)}% of ${formatBytes(item.size)}`
}

/** A small panel of the files being sent to the server. */
export function UploadPanel() {
  const items = useUploads()
  if (!items.length) return null
  const open = items.some((item) => item.state === 'waiting' || item.state === 'sending' || item.state === 'resuming')
  return (
    <section className="upload-panel" aria-label="Uploads">
      <header>
        <strong>{open ? 'Uploading files' : 'Uploads'}</strong>
        {!open && (
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Close uploads" onClick={() => uploader.clearFinished()}>
            <Icon name="close" size={14} />
          </button>
        )}
      </header>
      <ul>
        {items.map((item) => (
          <li key={item.key} className={`upload-row upload-${item.state}`}>
            <span className="upload-name" title={item.name}>
              {item.name}
            </span>
            <span className="upload-status" role={item.state === 'failed' ? 'alert' : undefined}>
              {status(item)}
            </span>
            {(item.state === 'waiting' || item.state === 'sending' || item.state === 'resuming') && (
              <>
                <progress className="upload-bar" max={100} value={percent(item)} aria-label={`${item.name} progress`} />
                <button type="button" className="link-btn" onClick={() => uploader.cancel(item.key)}>
                  Cancel
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
