// The server's backups that hold this person's library, for the Where list: the server answers with no folders, only their state.
import {collect} from '../net/client.js'
import type {ServerBackupFact} from '../../shared/serverMode.js'
import type {ServerClient} from './serverClient.js'

const MAX_BYTES = 256 * 1024

/** The backups now; undefined when the server cannot say (an older server has no such route, or it failed): the ones known stay. */
export async function fetchBackups(client: Pick<ServerClient, 'request'>, signal?: AbortSignal): Promise<ServerBackupFact[] | undefined> {
  const response = await client.request('GET', '/api/v1/me/backups', {timeoutMs: 15_000, signal})
  if (response.status !== 200) return response.res.resume(), undefined
  const body = JSON.parse((await collect(response.res, MAX_BYTES)).toString('utf8')) as {backups?: unknown}
  if (!Array.isArray(body.backups)) return undefined
  return body.backups
    .filter((row): row is ServerBackupFact => !!row && typeof row.id === 'string' && (row.mode === 'backup' || row.mode === 'mirror'))
    .map((row) => ({id: row.id, mode: row.mode, ...(typeof row.lastRun === 'number' ? {lastRun: row.lastRun} : {}), ...(row.problem === true ? {problem: true as const} : {}), ...(row.running === true ? {running: true as const} : {}), ...(typeof row.files === 'number' && row.files >= 0 ? {files: Math.trunc(row.files)} : {})}))
}
