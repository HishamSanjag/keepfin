// A download running on the person's Keepfin Server, as a normal Job of the queue (id `server:<requestId>`).
import type {Job, JobStatus} from '../shared/contracts'
import type {RemoteJobRow} from '../shared/devices'

const PREFIX = 'server:'

export const isServerJob = (id: string) => id.startsWith(PREFIX)
export const serverRequestId = (id: string) => id.slice(PREFIX.length)

function statusOf(row: RemoteJobRow): JobStatus {
  if (row.stage === 'coming') return 'downloading'
  switch (row.state) {
    case 'sending':
      return 'queued'
    case 'refused':
      return 'failed'
    case 'consent':
      return 'paused'
    default:
      return row.state
  }
}

/** The row the server sent, as a Job: the server's whole job when it sent one, else what the row itself says. */
export function serverJobOf(row: RemoteJobRow): Job {
  const coming = row.stage === 'coming'
  const status = statusOf(row)
  const done = row.state === 'completed'
  return {
    url: row.url,
    title: row.title ?? row.url,
    label: row.label ?? 'Download',
    kind: row.kind ?? 'video',
    provider: row.provider,
    format: {type: 'video', codec: 'auto', container: 'mp4'},
    options: {} as Job['options'],
    ...row.job,
    id: PREFIX + row.requestId,
    status,
    percent: coming ? (row.comingPercent ?? 0) : row.percent,
    speed: coming ? undefined : row.speed,
    eta: coming ? undefined : row.eta,
    ...(coming ? {downloadedBytes: undefined} : {}),
    totalBytes: row.totalBytes ?? row.job?.totalBytes,
    fileSize: done ? (row.job?.fileSize ?? row.totalBytes) : undefined,
    error: row.error ?? row.job?.error,
    space: row.space,
    createdAt: row.createdAt,
    completedAt: row.finishedAt ?? row.job?.completedAt,
    file: undefined,
    files: undefined,
    group: undefined,
    collectionId: undefined,
    owner: undefined,
    attachVideo: undefined,
    playlist: undefined,
    runsOn: 'server',
    serverStage: row.stage,
    comingPercent: row.comingPercent,
    itemId: row.itemId ?? row.job?.itemId,
    thumbnail: row.picture || row.job?.thumbnail ? 'server' : undefined,
  }
}

/** The server downloads among the rows of the devices state. */
export const serverJobsOf = (rows: RemoteJobRow[] | undefined): Job[] => (rows ?? []).filter((row) => row.runsOn === 'server').map(serverJobOf)
