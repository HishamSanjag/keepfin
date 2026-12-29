import {useCallback, useEffect, useState} from 'react'
import type {HistoryRow} from '../../shared/devices'
import type {ServerConnectArgs} from '../../shared/serverMode'
import {messageOf, request} from '../bridge'
import {formatBytes, providerFromUrl, relativeTime} from '../format'
import {useLibItem} from '../library/libStore'
import {artUrl} from '../media'
import {Thumbnail} from '../ui/Thumbnail'
import {useServerLink} from '../serverLink'
import {Badge, Button, InlineAlert} from '../ui/controls'

/** Where a record ran, in one quiet phrase. */
export function whereWords(row: HistoryRow): string {
  return row.where === 'server' ? 'on your server' : `on ${row.ranOn}`
}

const ask = (op: 'serverHistory' | 'serverHistoryRemove', server?: ServerConnectArgs) => request<{records: HistoryRow[]}>({op, ...(server ? {server} : {})})

/**
 * The person's download history kept by the server (their server and every device), the same on every device. This PC's own downloads are
 * sent there too, so a record this PC sent is left out here: the local row stands for it. Removing one removes it everywhere; no file is touched.
 */
export type ServerRecords = {records: HistoryRow[]; error: string; remove(id: string): Promise<void>}

export function useServerRecords(): ServerRecords {
  const link = useServerLink()
  const connected = !!link.state?.connection
  const stamp = link.state?.status.lastSyncAt ?? 0
  const [records, setRecords] = useState<HistoryRow[]>([])
  const [error, setError] = useState('')
  const show = useCallback((answer: {records: HistoryRow[]}) => {
    setRecords(answer.records.filter((row) => !row.mine))
    setError('')
  }, [])
  const load = useCallback(() => {
    ask('serverHistory')
      .then(show)
      .catch((caught) => setError(messageOf(caught)))
  }, [show])
  useEffect(() => {
    if (connected) load()
  }, [connected, stamp, load])
  const remove = (id: string) =>
    ask('serverHistoryRemove', {historyId: id} as ServerConnectArgs)
      .then(show)
      .catch((caught) => setError(messageOf(caught)))
  return {records: connected ? records : [], error, remove}
}

/**
 * A record's picture: the cover of the item it became when that is in the library, else the server's picture of the download
 * ('job:<requestId>', kept while the server keeps the job), else the kind's glyph.
 */
function RecordPicture({row}: {row: HistoryRow}) {
  const itemId = row.itemId ?? (row.picture?.startsWith('item:') ? row.picture.slice(5) : undefined)
  const item = useLibItem(itemId)
  const label = row.title ?? row.url
  if (item?.hasArt)
    return (
      <div className={`thumb thumb-${row.kind ?? 'video'} thumb-lib`}>
        <img src={artUrl(item.id)} alt={`Artwork for ${label}`} draggable={false} decoding="async" loading="lazy" />
      </div>
    )
  const job = row.picture?.startsWith('job:') ? `server:${row.picture.slice(4)}` : undefined
  return <Thumbnail jobId={job} ready kind={row.kind ?? 'video'} lazy label={label} className="thumb-lib" />
}

/** One record of the server's history as a row of the one history list. */
export function RecordRow({row, onRemove}: {row: HistoryRow; onRemove(): void}) {
  return (
    <li className={`lib-row lib-${row.state}`} aria-label={row.title ?? row.url} data-where={row.where}>
      <RecordPicture row={row} />
      <div className="lib-text">
        <span className="lib-title" title={row.title ?? row.url}>
          {row.title ?? row.url}
        </span>
        <span className="lib-meta">
          {row.state !== 'completed' && <Badge tone={row.state === 'failed' ? 'danger' : undefined}>{row.state === 'failed' ? 'Failed' : 'Cancelled'}</Badge>}
          <span className="sep-list">
            {[providerFromUrl(row.url), row.label, whereWords(row)].filter(Boolean).map((part, index) => (
              <span key={index}>{part}</span>
            ))}
          </span>
        </span>
        {row.state === 'failed' && <span className="job-error">{row.error || 'The download stopped unexpectedly.'}</span>}
      </div>
      <span className="lib-size tabular">{row.state === 'completed' && row.size ? formatBytes(row.size) : ''}</span>
      <span className="lib-date tabular">{relativeTime(row.finishedAt)}</span>
      <div className="lib-actions">
        <Button size="sm" variant="ghost" icon="close" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  )
}

export const RecordsError = ({error}: {error: string}) => (error ? <InlineAlert>{error}</InlineAlert> : null)
