// Each person other than the primary one has their own Activity list and followed artists (a Keepfin Server). Their stores open on
// first use under the person's folder; the primary person's stay the host's own, so the desktop is unchanged.
import path from 'node:path'
import type {PushEvent, Snapshot} from '../shared/contracts.js'
import {ownerOf} from '../shared/jobsFor.js'
import {ActivityRecorder, ActivityStore} from './activity.js'
import {ArtistFollowing, type ArtistHost} from './library/artists.js'

export const RELEASE_CACHE_MS = 12 * 3_600_000

type Fetchers = Pick<ArtistHost, 'resolveChannel' | 'listReleases'>

/** One answer per artist for everyone: a channel is found once, and its releases are read once per 12 hours (`fresh` reads again). */
export function sharedFetchers(inner: Fetchers, now: () => number = Date.now): Fetchers {
  const channels = new Map<string, Promise<string | undefined>>()
  const releases = new Map<string, {at: number; hits: ReturnType<Fetchers['listReleases']>}>()
  return {
    resolveChannel(name, key) {
      const known = channels.get(key)
      if (known) return known
      const asked = inner.resolveChannel(name, key)
      channels.set(key, asked)
      // a failed or empty search is asked again next time
      void asked.then((channel) => channel || channels.delete(key), () => channels.delete(key))
      return asked
    },
    listReleases(channelId, fresh) {
      const known = releases.get(channelId)
      if (known && !fresh && now() - known.at < RELEASE_CACHE_MS) return known.hits
      const hits = inner.listReleases(channelId)
      const entry = {at: now(), hits}
      releases.set(channelId, entry)
      hits.catch(() => {
        if (releases.get(channelId) === entry) releases.delete(channelId)
      })
      return hits
    },
  }
}

export type PersonalStores = {activity: ActivityStore; recorder: ActivityRecorder; artists: ArtistFollowing}

export class Personal {
  private readonly open = new Map<string, Promise<PersonalStores>>()
  private readonly removed = new Set<string>()

  constructor(
    private readonly deps: {
      folder(personId: string): string
      /** Everyone with a followed-artists file on disk. */
      followers(): string[]
      primaryPersonId(): string
      push(event: PushEvent, to: string): void
      snapshot(): Snapshot
      artistHost(): ArtistHost
      /** Runs work as the person, so downloads it makes carry their stamp and their default spaces. */
      as<T>(personId: string, work: () => Promise<T>): Promise<T>
    },
  ) {}

  /** The person's stores, opened on first use. */
  forPerson(personId: string): Promise<PersonalStores> {
    if (this.removed.has(personId)) return Promise.reject(new Error('That person was removed.'))
    let known = this.open.get(personId)
    if (!known) {
      known = this.create(personId)
      this.open.set(personId, known)
      known.catch(() => this.open.delete(personId))
    }
    return known
  }

  private async create(personId: string): Promise<PersonalStores> {
    const dir = this.deps.folder(personId)
    const activity = new ActivityStore({file: path.join(dir, 'activity.json'), onChange: (list) => this.deps.push({type: 'activity', activity: list}, personId)})
    await activity.init()
    const recorder = new ActivityRecorder({store: activity, focused: () => false})
    recorder.seed(this.theirs(this.deps.snapshot(), personId))
    const artists = new ArtistFollowing(path.join(dir, 'following.json'), this.deps.artistHost(), (state) => this.deps.push({type: 'following', state}, personId))
    return {activity, recorder, artists}
  }

  /** The snapshot with only the downloads this person started. */
  private theirs(snapshot: Snapshot, personId: string): Snapshot {
    return {...snapshot, jobs: snapshot.jobs.filter((job) => ownerOf(job, this.deps.primaryPersonId()) === personId)}
  }

  /** Feeds each owner's recorder the downloads they started (their store opens if they have downloads but no one has asked yet). */
  consume(snapshot: Snapshot) {
    const primary = this.deps.primaryPersonId()
    for (const owner of new Set(snapshot.jobs.map((job) => ownerOf(job, primary)))) {
      if (owner === primary) continue
      void this.forPerson(owner)
        .then((stores) => stores.recorder.consume(this.theirs(snapshot, owner)))
        .catch(() => {})
    }
  }

  /** Looks at the due artists of everyone who follows any, whether or not they have been opened since the start. */
  async checkArtists() {
    const primary = this.deps.primaryPersonId()
    for (const id of this.deps.followers()) {
      if (id === primary) continue
      const stores = await this.forPerson(id).catch(() => undefined)
      // as the person, so what a check downloads is theirs and goes to their own space
      if (stores) await this.deps.as(id, () => stores.artists.check(undefined, false)).catch(() => {})
    }
  }

  /** Closes a removed person's stores for good, before their folder is deleted, so nothing rewrites it. */
  async forget(personId: string) {
    this.removed.add(personId)
    const known = this.open.get(personId)
    this.open.delete(personId)
    const stores = await known?.catch(() => undefined)
    await Promise.all([stores?.artists.close(), stores?.activity.close()])
  }

  async close() {
    await Promise.all([...this.open.values()].map((one) => one.then((stores) => stores.activity.close(), () => {})))
  }
}
