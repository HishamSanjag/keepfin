// What a server hands to the sync routes for downloads an app asks for (apps/server/routes/syncJobs.ts): the queue, reached as a person.
import fs from 'node:fs/promises'
import type {DownloadManager, RemoteJobView} from '../manager.js'

export interface HostJobs {
  spaces(): {id: string; name: string}[]
  /** Inspects the link and queues it as [personId] (their sign-ins, spaces and storage limit); the same [jobId] again changes nothing. */
  create(personId: string, input: {jobId: string; url: string; format: unknown; options?: unknown; space?: string; musicVideo?: boolean; joinPlaylist?: string}): Promise<void>
  view(jobId: string): RemoteJobView | undefined
  subscribe(listener: () => void): () => void
  freeBytes(): Promise<number | undefined>
}

export function hostJobs(deps: {queue: DownloadManager; as: <T>(personId: string, work: () => Promise<T>) => Promise<T>; defaultOptions: (personId: string) => unknown}): HostJobs {
  const {queue} = deps
  return {
    spaces: () => queue.getSettings().library.spaces.map((space) => ({id: space.id, name: space.name})),
    create: (personId, input) =>
      deps.as(personId, async () => {
        if (queue.remoteView(input.jobId)) return
        await queue.inspect(input.url)
        await queue.enqueue(input.url, input.format, input.options ?? deps.defaultOptions(personId), input.space, undefined, input.joinPlaylist, input.jobId, input.musicVideo)
      }),
    view: (jobId) => queue.remoteView(jobId),
    subscribe: (listener) => queue.subscribe(() => listener()),
    async freeBytes() {
      const stat = await fs.statfs(queue.getSettings().outDir).catch(() => undefined)
      return stat ? Number(stat.bavail) * Number(stat.bsize) : undefined
    },
  }
}
