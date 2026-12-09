// Turns the host's pushes (queue snapshots, collection discovery, library scans, engine updates) into log lines, one per change.
import path from 'node:path'
import type {Job, JobStatus, PushEvent} from '../../packages/shared/contracts.js'
import {formatBytes, safeLink, type Logger} from './log.js'

const name = (text: string) => `"${text.slice(0, 120)}"`

const host = (link: string) => {
  try {
    return new URL(link).hostname.replace(/^www\./, '')
  } catch {
    return safeLink(link)
  }
}

/** Watches pushes and logs what changed since the last one. `person` gives the name behind a job's owner (absent = the first owner). */
export class ActivityLog {
  private readonly jobs = new Map<string, JobStatus>()
  private readonly discoveries = new Map<string, string>()
  private readonly tools = new Map<string, string>()
  private scanning = false

  constructor(
    private readonly log: Logger,
    private readonly person: (owner: string | undefined) => string,
  ) {}

  /** Jobs already in the queue when the server starts are known, not news. */
  seed(jobs: Job[]): void {
    for (const job of jobs) this.jobs.set(job.id, job.status)
  }

  observe(event: PushEvent): void {
    if (event.type === 'snapshot') {
      this.jobsChanged(event.snapshot.jobs)
      for (const tool of event.snapshot.engine.tools) this.toolChanged(tool.name, tool.state, tool.message)
    } else if (event.type === 'discovery') {
      this.discovered(event.discovery)
    } else if (event.type === 'library') {
      this.scanned(event.library)
    }
  }

  private jobsChanged(jobs: Job[]) {
    const seen = new Set<string>()
    for (const job of jobs) {
      seen.add(job.id)
      const before = this.jobs.get(job.id)
      if (before === job.status) continue
      this.jobs.set(job.id, job.status)
      if (before === undefined) this.log.info('download', `queued ${name(job.title)} (${job.provider ?? host(job.url)}) for ${this.person(job.owner)}`)
      this.finished(job)
    }
    for (const id of this.jobs.keys()) if (!seen.has(id)) this.jobs.delete(id)
  }

  private finished(job: Job) {
    const who = this.person(job.owner)
    const title = name(job.title)
    if (job.status === 'completed') {
      const where = job.file ? ` in ${name(path.basename(path.dirname(job.file)))}` : ''
      this.log.info('download', `finished ${title} (${job.provider ?? host(job.url)}, ${formatBytes(job.fileSize ?? job.totalBytes)}), saved${where} for ${who}`)
    } else if (job.status === 'failed') {
      this.log.info('download', `failed ${title} for ${who}: ${job.error ?? 'no reason given'}`)
    } else if (job.status === 'cancelled') {
      this.log.info('download', `cancelled ${title} for ${who}`)
    }
  }

  private discovered(discovery: {id: string; title?: string; entries: unknown[]; state: string; error?: string}) {
    if (this.discoveries.get(discovery.id) === discovery.state) return
    this.discoveries.set(discovery.id, discovery.state)
    if (this.discoveries.size > 200) this.discoveries.delete(this.discoveries.keys().next().value as string)
    const title = discovery.title ? name(discovery.title) : 'a collection'
    if (discovery.state === 'completed') this.log.info('download', `collection found: ${title} with ${discovery.entries.length} items`)
    else if (discovery.state === 'failed') this.log.warn('download', `collection could not be read: ${title}: ${discovery.error ?? 'no reason given'}`)
  }

  private scanned(library: {scanning: boolean; items?: unknown[]; problems?: unknown[]}) {
    if (this.scanning && !library.scanning) {
      this.log.info('library', `scan finished: ${library.items?.length ?? 0} items, ${library.problems?.length ?? 0} problems`)
    }
    this.scanning = library.scanning
  }

  private toolChanged(tool: string, state: string, message: string | undefined) {
    if (this.tools.get(tool) === state) return
    this.tools.set(tool, state)
    if (state === 'error') this.log.warn('server', `engine update failed (${tool}): ${message ?? 'no reason given'}`)
  }
}
