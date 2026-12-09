// What the renderer asks for about downloads running on the Keepfin Server (structured requests only; main routes them).
import type {Operation} from '../shared/contracts'
import type {DevicesState} from '../shared/devices'
import type {ServerConnectArgs} from '../shared/serverMode'
import {request} from './bridge'
import {dismissRemoteJob} from './settings/devices/devicesApi'
import {isServerJob, serverJobsOf, serverRequestId} from './serverJobModel'
import {setServerJobs} from './store'

export {isServerJob, serverJobsOf, serverRequestId}

/** What a row can ask of its server download; `here` stops waiting and downloads it on this PC. */
export type ServerAction = 'pause' | 'resume' | 'cancel' | 'retry' | 'here' | 'remove'

/** Pause, resume, cancel, retry, remove or take it to this PC. */
export async function serverJobAction(id: string, action: ServerAction): Promise<void> {
  const requestId = serverRequestId(id)
  if (action === 'remove') {
    const state = await dismissRemoteJob(requestId)
    setServerJobs(serverJobsOf(state.remoteJobs))
    return
  }
  const answer = await request<{rows: DevicesState['remoteJobs']}>({op: 'serverJobAct', server: {job: {requestId, action}} as ServerConnectArgs})
  setServerJobs(serverJobsOf(answer.rows))
}

/** The store's `act` for a server job: only these operations mean something there. */
export async function actOnServerJob(op: Operation, id: string): Promise<undefined> {
  if (op !== 'pause' && op !== 'resume' && op !== 'cancel' && op !== 'retry' && op !== 'remove') throw new Error('That cannot be done to a download on the server.')
  await serverJobAction(id, op)
  return undefined
}

/** The server downloads known so far (asked once at start; the devices push keeps them current). */
export async function loadServerJobs(): Promise<void> {
  try {
    const state = await request<DevicesState>({op: 'devicesState'})
    setServerJobs(serverJobsOf(state.remoteJobs))
  } catch {
    // no server or no devices: nothing to show
  }
}
