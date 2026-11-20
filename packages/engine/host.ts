// The Keepfin host: the engine, queue, library and everything that answers a request, with no Electron in it.
// A shell (main.ts for the desktop app) hands in a Platform and a push function, and sends every request through `handle`.
import fs from 'node:fs/promises'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-static'
import {DownloadManager, REMOTE_CONSENT_BYTES} from './manager.js'
import type {PeopleRules} from './manager/people.js'
import {QueueJobPort} from './remoteJobs.js'
import {asPerson} from './manager/actor.js'
import {assertMayAct} from './ownership.js'
import {mayActOn, ownerOf, stampFor} from '../shared/jobsFor.js'
import {splitPatch} from '../shared/personalSettings.js'
import {createPersonalizer, type PeopleLike} from './personalize.js'
import {guardUrl} from './net/guard.js'
import {guardRequestLinks} from './net/request-links.js'
import {StudioEngine} from './engine/index.js'
import {ToolManager, unpackedPath} from './engine/tools.js'
import {InfoCache} from './engine/ytdlp.js'
import {ActivityRecorder, ActivityStore} from './activity.js'
import {DesktopNotifications} from './notifications.js'
import {ThumbnailStore} from './thumbnails.js'
import {thumbnailFrame} from './thumbnail-frame.js'
import {emptyCombineState} from '../shared/combine.js'
import {isActive} from '../shared/contracts.js'
import {LibraryIndex} from './library/index.js'
import {PlayCache} from './library/prepare.js'
import {HLS_PREFIX, type BrowserPlayback, type BrowserPlaybackFactory} from './library/browserPlayback.js'
import {handleLibraryRequest, importUpload, libraryOperations, type LibraryDeps} from './library/ops.js'
import {purgeKeepfinTrash} from './library/files.js'
import {FollowEngine} from './library/follow.js'
import {ArtistFollowing, artistHost, type ArtistHost} from './library/artists.js'
import {Personal, sharedFetchers} from './personal.js'
import {fetchArtistReleases, findArtistChannel} from './engine/music.js'
import {prefersAudio} from '../shared/providers.js'
import {UndoShelf} from './library/undo.js'
import {notFound, respondToMedia, type MediaRequest, type MediaResolver} from './library/protocol.js'
import {guardRequest, NOT_ALLOWED} from './library/guard.js'
import {mayOpenMedia} from './library/mediaGuard.js'
import {SpaceAccessStore} from './library/spaceAccess.js'
import {cleanSettingsPatch, reorderSpaces, saveSpace, shareSpace} from './library/spaceRules.js'
import {forgetPersonFolder, removeLibrary, usageByPerson, welcome, type PersonLibraryDeps, type RemoveChoice, type Usage} from './library/personLibrary.js'
import {ownedSpaces} from './library/spaceRules.js'
import {PersonLibraries} from './library/personLibraries.js'
import {convertMembers} from './library/convertMembers.js'
import {hostSync, type HostSync} from './library/hostSync.js'
import {hostJobs, type HostJobs} from './server/hostJobs.js'
import type {LibrarySession} from './store/persistence.js'
import {personalCarry} from './library/carry.js'
import {sanitizePrimary} from './library/convert.js'
import {moveLegacyPlaylists} from './library/legacyLists.js'
import {randomUUID} from 'node:crypto'
import {routesFor} from './library/personSpaces.js'
import {supportLink} from '../shared/support.js'
import {loadProfiles} from './store/profiles.js'
import {launchHelper, planStartOver, takeResult as takeStartOverResult} from './startOver.js'
import {bootKeepfinFolder, flagOffState, type KeepfinBoot} from './keepfinBoot.js'
import {findSignIns} from './signin/auto.js'
import {SignInStore} from './signin/store.js'
import {handleSignIn} from './signin/ops.js'
import {PersonalSignIns} from './signin/personal.js'
import {refusal} from './library/storageLimit.js'
import {siteByKey} from '../shared/core/signin.js'
import {unavailableState} from './net/ops.js'
import type {Platform} from './platform.js'
import type {PushEvent, Request, SignInState, Snapshot} from '../shared/contracts.js'
import type {LibraryImportResult, LibrarySnapshot} from '../shared/library.js'
import type {StorageArgs} from '../shared/storage.js'

/** Who is asking: the desktop app is always its owner. */
export type Caller = {personId: string; role: 'owner' | 'person'}

export type Host = {
  handle(request: Request, caller: Caller): Promise<unknown>
  /** [caller]: a person gets a 404 for anything hidden from them, the same as for an unknown id. */
  media(request: MediaRequest, caller?: Caller): Promise<Response>
  /** The real file name behind a media id, for a download's Content-Disposition. */
  mediaName(kind: string, id: string): Promise<string | undefined>
  /** Imports a cookies file the server itself wrote (never a path a browser chose) as [caller]'s own sign-ins. */
  importCookiesFile(file: string, caller?: Caller): Promise<Snapshot | SignInState>
  /** The server's sign-ins, or whether members may use them, changed: nobody's earlier answers are kept. */
  signInsChanged(): void
  /** Throws, in plain words, when adding to this space would go over its owner's storage limit (an upload asks before it starts). */
  checkRoom(space: string, caller: Caller, bytes?: number): void
  snapshot(): Snapshot
  /** The folder of a space that stores files (undefined for an unknown or smart space); the server checks uploads against it. */
  spaceFolder(spaceId: string, caller?: Caller): string | undefined
  /** Moves a file the server itself received into a space, as [caller]. Never takes a path from a browser. */
  importUploaded(space: string, file: string, subfolder: string, caller: Caller): Promise<LibraryImportResult>
  /** Makes a person's own default spaces the first time they are seen (safe to call again). */
  welcome(personId: string): Promise<void>
  /** How many items and bytes each person owns (people with nothing are missing). */
  libraryUsage(): Record<string, Usage>
  /** Takes a person's library away: [choice] 'delete' removes their items and folders, 'move' gives their spaces to [to]. */
  removeLibrary(personId: string, choice: RemoveChoice, to: string): Promise<{spaces: number; items: number}>
  /** Closes a removed person's open stores so nothing rewrites their folder once it is deleted. */
  forgetPerson(personId: string): Promise<void>
  /** The value as [caller] may see it (a person's own view, no server paths), or undefined when they are sent nothing. */
  personalize<T>(value: T, caller: Caller): T | undefined
  /** A server only: what the sync routes read of each person's library (apps/server/routes/sync.ts). */
  sync?: HostSync
  /** A server only: the queue as a person, for downloads an app asks for. */
  jobs?: HostJobs
  /** Starts the background work (library scan, follow checks, the saved icon); call once the shell's window exists. */
  start(): void
  close(): Promise<void>
}

export type {MediaRequest}

const unavailable = () => new Error('This is not available on the server.')
const need = <T>(member: T | undefined): T => {
  if (member === undefined) throw unavailable()
  return member
}
const noShortcuts = {
  writeShortcutLink: () => false,
  readShortcutLink: (): never => {
    throw new Error('No shortcuts here.')
  },
}

export type HostOptions = {
  /** The person whose downloads carry no owner stamp (the desktop's own person; the server sets its first owner). */
  primaryPersonId?: string | (() => string)
  /** Each person's own stores (a Keepfin Server); the desktop has none and only ever has its primary person. */
  people?: PeopleLike
  /** How an artist's channel and releases are found (tests supply stubs; the engine's own by default). */
  artistFetch?: Pick<ArtistHost, 'resolveChannel' | 'listReleases'>
  /** A server's conversion for browsers that cannot play a file as it is; the desktop app passes none. */
  playback?: BrowserPlaybackFactory
  /** True for an id that is a real person (a space is shared only with people); absent: every id counts. */
  knownPerson?: (personId: string) => boolean
  /** A person's name, for "from <name>" on a shared space and for the log. */
  personName?: (personId: string) => string | undefined
  /** One plain line about who owns or shares what, for the server's log. */
  audit?: (line: string) => void
  /** A person's storage limit in bytes (absent: none). */
  limitOf?: (personId: string) => number | undefined
  /** Whether members may use the first person's site sign-ins when they have none of their own for a site. */
  sharedSignIns?: () => boolean
  /** A line for the server's log. */
  log?: (level: 'info' | 'warn' | 'error', area: 'people' | 'download' | 'upload' | 'library', line: string) => void
  /** A server only: everyone has a library of their own in the Keepfin folder; this file lists them (person to library). */
  libraries?: {registryFile: string; /** Tests stop the first owner's rebuild at a named point, as a crash would. */ fault?(point: string): void | Promise<void>}
}

export async function startHost(platform: Platform, push: (event: PushEvent, to?: string) => void, options: HostOptions = {}): Promise<Host> {
  const primaryOption = options.primaryPersonId ?? 'local'
  // the server learns its first owner only at setup, so the id is asked for each time
  const primaryPersonId = () => (typeof primaryOption === 'function' ? primaryOption() : primaryOption)
  let librarySeq = 0
  let manager: DownloadManager | undefined
  let library: LibraryIndex | undefined
  let playCache: PlayCache | undefined
  let browserPlayback: BrowserPlayback | undefined
  let followEngine: FollowEngine | undefined
  /** A system notification that opens Settings › Storage; set once the notification preferences are read. */
  let notifyCopies: ((note: {title: string; body: string}) => void) | undefined
  let activityStore: ActivityStore | undefined
  let personal: Personal | undefined
  let folderBoot: KeepfinBoot | undefined
  let personLibraries: PersonLibraries | undefined
  let startingOver = false
  const close = async () => {
    followEngine?.stop()
    await Promise.all([manager?.close(), (library?.close() ?? Promise.resolve()).then(() => personLibraries?.close()).then(() => folderBoot?.close()), activityStore?.close(), personal?.close()]).finally(() => {
      playCache?.close()
      browserPlayback?.close()
    })
  }
  try {
    return await build()
  } catch (error) {
    await close().catch(() => {})
    throw error
  }

  async function build(): Promise<Host> {
    const userData = platform.paths.userData
    const tools = new ToolManager({
      dir: path.join(userData, 'tools'),
      resources: platform.tools.resources,
      execPath: platform.tools.execPath,
      electron: platform.tools.electron,
      nodeVersion: process.versions.node,
      ffmpegStatic,
      channel: () => manager?.getSettings().engine.channel ?? 'stable',
    })
    const engine = new StudioEngine(
      tools,
      new InfoCache(path.join(userData, 'cache', 'info')),
      {ytDlpCacheDir: path.join(userData, 'cache', 'yt-dlp'), choicesFile: path.join(userData, 'music-choices.json'), userAgent: `Keepfin/${platform.appVersion} (https://github.com/HishamSanjag/keepfin)`},
    )
    const ffmpegPath = () => tools.ffmpeg() ?? (ffmpegStatic ? unpackedPath(ffmpegStatic) : undefined)
    const thumbnails = new ThumbnailStore(path.join(userData, 'thumbnails-v1'), {frame: thumbnailFrame, resize: platform.resizeImage})
    // Downloads other devices ask for ("Download on…") reach the queue through this port; it is attached once the queue exists.
    const jobPort = new QueueJobPort()
    // who owns each space and who else gets in (the desktop never has more than its own person)
    const spaceAccess = new SpaceAccessStore(path.join(userData, 'space-access.json'), primaryPersonId)
    // a person's favorites and plays follow an item when it changes library (a server with a library per person)
    const carry = options.people && options.libraries ? personalCarry((personId) => options.people!.forPerson(personId).state) : undefined
    const libraryLog = (level: 'info' | 'warn' | 'error', line: string) => options.log?.(level, 'library', line)
    // The Keepfin folder is on from 1.0.0; KEEPFIN_FOLDER=0 starts the app without it (the earlier, folder-less behaviour, kept for tests).
    if (process.env.KEEPFIN_FOLDER !== '0') {
      folderBoot = await bootKeepfinFolder({
        deviceDir: userData,
        // the first owner's library is rebuilt from their part only before anything opens it (once; a stopped run is picked up again)
        beforeOpen: options.libraries
          ? async () => {
              await sanitizePrimary({
                deviceDir: userData,
                registryFile: options.libraries!.registryFile,
                journalFile: path.join(path.dirname(options.libraries!.registryFile), 'conversion.jsonl'),
                store: {newId: randomUUID, now: Date.now, appVersion: platform.appVersion},
                primaryId: primaryPersonId,
                ownerOf: (spaceId) => spaceAccess.ownerOf(spaceId as string),
                others: () => spaceAccess.owners().filter((id) => id !== primaryPersonId()),
                nameOf: options.personName,
                carry,
                log: libraryLog,
                fault: options.libraries!.fault,
              })
            }
          : undefined,
        userMusicDir: platform.paths.music,
        ffmpeg: ffmpegPath,
        appVersion: platform.appVersion,
        pickFolder: (defaultPath) => need(platform.pickFolder)(defaultPath),
        openPath: async (target) => {
          const failure = await need(platform.openPath)(target)
          if (failure) throw new Error(failure)
        },
        shortcuts: platform.shortcuts ?? noShortcuts,
        // cloud sign-in: the system browser, and tokens encrypted with the platform's secure storage
        cloud: platform.openExternal ? {box: platform.secretBox, openExternal: platform.openExternal} : undefined,
        devices: {box: platform.secretBox, jobs: jobPort, firewall: platform.firewall},
        trash: platform.trash,
        notify: (note) => notifyCopies?.(note),
        saveReportDialog: (text) => need(platform.saveReportDialog)(text),
        push,
        // Writers are fenced while the migration runs: follow checks stop, active downloads pause.
        pause: async () => {
          followEngine?.stop()
          for (const job of manager?.snapshot().jobs ?? []) if (isActive(job.status)) await manager?.pause(job.id).catch(() => {})
        },
        resume: () => {
          if (folderBoot?.live) followEngine?.start()
        },
        relaunch: platform.relaunch,
        // Change location: downloads and the index let go of the folder; the window then shows the move and Keepfin restarts once, at the end
        closeLibrary: async () => {
          followEngine?.stop()
          await manager?.close()
          await library?.close()
          manager = undefined
          library = undefined
        },
      })
    }
    // a server keeps a library per person in the Keepfin folder; the index reads and writes them all as one
    if (options.libraries && options.people && folderBoot?.persistence && folderBoot.folder) {
      // a member's library from the first build moves into a folder of its own once (files stay where they are)
      await convertMembers({
        deviceDir: userData,
        media: folderBoot.folder.root,
        registryFile: options.libraries.registryFile,
        journalFile: path.join(path.dirname(options.libraries.registryFile), 'members-conversion.jsonl'),
        store: {newId: randomUUID, now: Date.now, appVersion: platform.appVersion},
        nameOf: options.personName,
        log: libraryLog,
        fault: options.libraries.fault && ((point) => options.libraries!.fault!(`member:${point}`)),
      })
      personLibraries = await PersonLibraries.open(
        {
          file: options.libraries.registryFile,
          folder: folderBoot.folder,
          primary: folderBoot.persistence,
          store: {deviceDir: userData, newId: randomUUID, now: Date.now, appVersion: platform.appVersion},
          isPrimary: (id) => id === primaryPersonId(),
          primaryId: primaryPersonId,
          carry,
          ownerOf: (spaceId) => spaceAccess.ownerOf(spaceId as string),
          hasOwner: (spaceId) => spaceAccess.hasOwner(spaceId as string),
          claim: (spaceId, personId) => spaceAccess.adopt(spaceId, personId),
          nameOf: options.personName,
          log: options.log,
        },
        spaceAccess.owners(),
      )
    }
    const index = new LibraryIndex({
      // Behind the first-start and setup screens the old library.json is only read (by the setup window), never written.
      file: folderBoot && !folderBoot.live ? path.join(userData, 'cache', 'library-gate.json') : path.join(userData, 'library.json'),
      persistence: personLibraries?.partition ?? folderBoot?.persistence,
      // Music on this PC: the person's Music folder to begin with; files in the Keepfin folder are never listed there.
      device: {file: path.join(userData, 'device-music.json'), folders: () => [platform.paths.music], keepfinRoot: () => folderBoot?.root},
      artDir: path.join(userData, 'library-art'),
      ffmpeg: ffmpegPath,
      jobs: () => manager?.completedJobs() ?? [],
      songPending: (id) => manager?.isPending(id) ?? false,
      // A finished job's saved thumbnail becomes durable library artwork.
      jobArt: async (job) => {
        if (!job.thumbnail || !manager) return
        const url = await thumbnails.get({url: job.thumbnail}, job.id)
        const match = url && /^data:(image\/[a-z]+);base64,(.+)$/.exec(url)
        return match ? {bytes: Buffer.from(match[2], 'base64'), mime: match[1]} : undefined
      },
    })
    library = index
    // files that came down from a Keepfin Server are found by the same scan that finds any new file
    folderBoot?.onServerFiles(() => void index.scan().catch(() => undefined))
    playCache = new PlayCache(path.join(userData, 'play-cache'), ffmpegPath)
    const cache = playCache
    browserPlayback = options.playback?.({cache, ffmpeg: ffmpegPath, lookup: (id) => index.lookup(id)})
    await index.init()
    // a server from before libraries were split: what a member's space holds in the first owner's library moves to its owner's
    await personLibraries?.moveToOwners(() => index.flush())
    // a person's own playlists kept in their state file (before libraries were split) go into their library
    if (personLibraries && options.people) {
      const lists = personLibraries
      await moveLegacyPlaylists({
        index,
        people: () => lists.people(),
        stateOf: (personId) => options.people!.forPerson(personId).state,
        spaceOf: (personId) => index.spaces().find((space) => spaceAccess.ownerOf(space.id) === personId)?.id,
        adopt: (personId, listId) => lists.adoptList(personId, listId),
        nameOf: options.personName,
        log: options.log,
      }).catch((error) => options.log?.('error', 'library', `moving playlists into their libraries failed: ${error instanceof Error ? error.message : String(error)}`))
    }
    // Keepfin's own sign-ins: encrypted with the OS, decrypted into a private temp file only for the length of one engine run.
    const signInStore = new SignInStore({dir: path.join(userData, 'signin'), vault: platform.signInVault})
    void signInStore.sweepTemp()
    const signInWindow = platform.signInWindow?.(signInStore)
    const asViewer = (owner: string | undefined) => ({personId: owner ?? primaryPersonId(), role: 'person' as const})
    /** What the queue asks about people: their default spaces and what they may look at or add to. */
    const peopleRules: PeopleRules = {
      routesFor: (owner) => (owner === undefined || owner === primaryPersonId() ? undefined : routesFor(ownedSpaces(ruleDeps, owner), spaceAccess.routesOf(owner))),
      visibleFor(owner, needs) {
        const see = personalizer.visibility(asViewer(owner))
        return see.restricted ? (item) => see.mayIn(item.space, needs) : undefined
      },
      mayAdd: (owner, spaceId) => personalizer.visibility(asViewer(owner)).mayIn(spaceId, 'add'),
      cookiesFor: (owner, url) => signIns?.sourceFor(owner, url),
      sharesSignIns: () => options.sharedSignIns?.() ?? false,
      checkRoom: (owner, spaceId, bytes) => checkRoom(owner ?? primaryPersonId(), spaceId, 'download', bytes),
    }
    const queue = new DownloadManager({
      people: options.people ? peopleRules : undefined,
      signIns: signInStore.finder(findSignIns),
      store: path.join(userData, 'queue.json'),
      defaultOutDir: path.join(platform.paths.downloads, 'Keepfin'),
      engine,
      library: index,
      libraryFolders: {
        music: path.join(platform.paths.music, 'Keepfin'),
        videos: path.join(platform.paths.videos, 'Keepfin'),
      },
      // A link another device sends is checked (every redirect hop, every address) before anything is opened for it, and the
      // person here is asked first when the download is large or the connection is metered.
      remote: folderBoot?.live
        ? {
            guard: async (url, signal) => void (await guardUrl(url, {}, signal)),
            consentBytes: REMOTE_CONSENT_BYTES,
            metered: () => platform.metered(),
            originOf: (id) => folderBoot?.jobOrigin(id),
          }
        : undefined,
    })
    manager = queue
    // each person's own site sign-ins (a server only); the first person's is the queue's own file
    const signIns = options.people ? new PersonalSignIns({fileOf: (id) => (id === primaryPersonId() ? (queue.primaryCookiesFile ?? path.join(userData, 'cookies.txt')) : path.join(options.people!.folder(id), 'cookies.txt')), primary: primaryPersonId, shared: options.sharedSignIns ?? (() => false)}) : undefined
    jobPort.attach(queue)
    await queue.init()
    await queue.followMovedFiles(userData).catch((error) => console.error('Download history could not follow the moved files:', error))
    // Seeds from the bundled copy (or downloads on first run) in the background.
    void tools.ytDlp().catch(() => {})
    const retain = (ids: string[]) => void thumbnails.retain(ids).catch(() => {})
    let retainedIds = queue
      .snapshot()
      .jobs.map((job) => job.id)
      .join('|')
    retain(queue.snapshot().jobs.map((job) => job.id))
    // Activity centre: recorded here from real events, independent of system notification settings.
    const activity = new ActivityStore({
      file: path.join(userData, 'activity.json'),
      onChange: (list) => push({type: 'activity', activity: list}, primaryPersonId()),
    })
    activityStore = activity
    await activity.init()
    const recorder = new ActivityRecorder({store: activity, focused: platform.focused})
    // the primary person's list holds their own downloads (unstamped ones); everyone else's go to their own list
    const ownJobs = (snapshot: Snapshot): Snapshot => ({...snapshot, jobs: snapshot.jobs.filter((job) => ownerOf(job, primaryPersonId()) === primaryPersonId())})
    recorder.seed(ownJobs(queue.snapshot()))
    recorder.appStarted(platform.appVersion)
    const notifications = new DesktopNotifications({
      store: path.join(userData, 'notifications.json'),
      initial: queue.snapshot(),
      supported: platform.notifications.supported,
      batchMs: 5000,
      show: platform.notifications.show,
      progress: platform.notifications.progress,
    })
    await notifications.init()
    index.subscribePush((event) => {
      librarySeq = event.type === 'library' ? (event.library.seq ?? librarySeq) : event.seq
      push(event)
    })
    const follow = new FollowEngine({
      index,
      host: queue,
      onFound: (found) => push({type: 'follow', found}, primaryPersonId()),
      onQueued: (queued) => recorder.syncFound(queued, queue.snapshot()),
      onHeld: (held) => recorder.syncHeld(held, queue.snapshot()),
      notify: ({title, body}) => {
        const preferences = notifications.snapshot()
        if (!platform.notify || !platform.notifications.supported || !preferences.preferences.enabled) return
        platform.notify({title, body, silent: !preferences.preferences.sound, kind: 'collections'})
      },
    })
    followEngine = follow
    // one shared answer per artist for everyone's follow checks
    const fetchers = sharedFetchers(options.artistFetch ?? {resolveChannel: (name, key) => findArtistChannel(name, key), listReleases: (channelId) => fetchArtistReleases(channelId)})
    const releaseHost = () => artistHost(queue, fetchers.resolveChannel, fetchers.listReleases, (url) => prefersAudio(url))
    const artists = new ArtistFollowing(path.join(userData, 'following.json'), releaseHost(), (state) => push({type: 'following', state}, primaryPersonId()))
    const people = options.people
    if (people) {
      personal = new Personal({
        folder: (id) => people.folder(id),
        followers: () => people.followers(),
        primaryPersonId,
        push,
        snapshot: () => queue.snapshot(),
        artistHost: releaseHost,
        as: (personId, work) => asPerson(stampFor(personId, primaryPersonId()), work),
      })
    }
    // followed artists are looked at a little after launch and then every 15 minutes; each artist is read at most twice a day
    const checkArtists = () => {
      void artists.check(undefined, false).catch(() => {})
      void personal?.checkArtists()
    }
    setTimeout(checkArtists, 45_000).unref()
    setInterval(checkArtists, 15 * 60_000).unref()
    notifyCopies = ({title, body}) => {
      const preferences = notifications.snapshot()
      if (!platform.notify || !platform.notifications.supported || !preferences.preferences.enabled) return
      platform.notify({title, body, silent: !preferences.preferences.sound, kind: 'copies'})
    }
    // how Undo is remembered, for the library and for download history
    const undoShelf = new UndoShelf()
    // Deleted files wait in the Keepfin trash for Undo and for a month; once, a little after the library opens, the old ones go
    if (folderBoot?.root) {
      const root = folderBoot.root
      setTimeout(() => void purgeKeepfinTrash(root, Date.now(), undoShelf.held()).catch((error) => console.error('Keepfin trash purge failed:', error)), 30_000).unref()
    }
    const personalizer = createPersonalizer({index, access: spaceAccess, people: options.people, ownership: personLibraries, primaryPersonId, jobOwner: (id) => queue.jobOwner(id), nameOf: options.personName})
    const nameOf = (personId: string) => options.personName?.(personId) ?? 'someone'
    /** Tells everyone connected that spaces or sharing changed, so each gets their own view again. */
    const everyoneAgain = () => {
      push({type: 'snapshot', snapshot: queue.snapshot()})
      push({type: 'library', library: {...index.snapshot(), seq: librarySeq}})
    }
    const ruleDeps: PersonLibraryDeps = {
      manager: queue,
      index,
      access: spaceAccess,
      root: () => folderBoot?.root,
      primary: primaryPersonId,
      isPerson: (id) => options.knownPerson?.(id) ?? true,
      nameOf,
      audit: (line) => options.audit?.(line),
      changed: everyoneAgain,
      endDownloads: async (personId) => {
        const theirs = queue.snapshot().jobs.filter((job) => ownerOf(job, primaryPersonId()) === personId)
        for (const job of theirs) if (isActive(job.status)) await queue.cancel(job.id).catch(() => {})
        await queue.clear((job) => ownerOf(job, primaryPersonId()) === personId)
      },
    }
    /** A person's library and default spaces exist before anything is asked of them (the library first, so their spaces land in it). */
    const welcomeTo = async (personId: string) => {
      await personLibraries?.ensure(personId)
      await welcome(ruleDeps, personId)
    }
    const isPrimary = (caller: Caller) => caller.personId === primaryPersonId()
    /** The caller's own saved defaults (a person other than the primary one); the request's own choices win over them. */
    const defaultsOf = (caller: Caller) => (isPrimary(caller) ? undefined : personalizer.prefs(caller).get().settings)
    // storage limits: what a person holds is counted once per tick, so a batch of links does not walk the library for each one
    let usageMemo: ReturnType<typeof usageByPerson> | undefined
    const usedBy = (personId: string) => {
      if (!usageMemo) {
        usageMemo = usageByPerson(ruleDeps)
        queueMicrotask(() => void (usageMemo = undefined))
      }
      return usageMemo.get(personId)?.bytes ?? 0
    }
    /** Refuses a download, upload or import into [spaceId] when the person who owns the space is at their limit. */
    function checkRoom(actor: string, spaceId: string, what: 'download' | 'upload', adding = 0): void {
      if (!options.limitOf) return
      const holder = spaceAccess.ownerOf(spaceId)
      const message = refusal(actor, holder, options.limitOf, usedBy, adding)
      if (!message) return
      options.log?.('warn', what, `${what} refused: "${nameOf(actor)}" is over the storage limit${holder === actor ? '' : ` of "${nameOf(holder)}" (their shared space)`}`)
      throw new Error(message)
    }
    const signInsChanged = (personId: string, message: string) => {
      options.log?.('info', 'people', message)
      const first = isPrimary({personId, role: 'owner'})
      // the first person's change reaches members only while they fall back on it
      queue.invalidateMetadata('Cookies changed. Inspect the link again.', first && options.sharedSignIns?.() ? undefined : {owner: first ? undefined : personId})
    }
    /** The sign-in requests of a server: each person sees and changes only their own. */
    function ownSignIns(op: 'signInState' | 'signInRemove', request: Request, caller: Caller): SignInState {
      const own = signIns!
      if (op === 'signInRemove') {
        const key = request.site
        const site = typeof key === 'string' ? siteByKey(key) : undefined
        if (!site) throw new Error('Unknown website.')
        if (own.removeSite(caller.personId, site.key)) signInsChanged(caller.personId, `sign-in removed by "${nameOf(caller.personId)}": ${site.name}`)
      }
      return own.state(caller.personId)
    }
    function clearOwnSignIns(caller: Caller): Snapshot {
      signIns!.clear(caller.personId)
      signInsChanged(caller.personId, `sign-ins cleared by "${nameOf(caller.personId)}"`)
      return queue.snapshot()
    }
    const libraryDeps: LibraryDeps = {
      index,
      follow,
      artists,
      manager: queue,
      cache,
      browserPlayback,
      ffmpeg: ffmpegPath,
      trash: platform.trash,
      keepfinRoot: () => folderBoot?.root,
      undo: undoShelf,
      playFrom: (itemId, fileName) => folderBoot?.playFromItem(itemId, fileName) ?? Promise.resolve(undefined),
      pickFiles: (kind) => need(platform.pickFiles)(kind),
      savePlaylist: (name) => need(platform.savePlaylistFile)(name),
      openPath: (file) => need(platform.openPath)(file),
      showInFolder: (file) => need(platform.showInFolder)(file),
      startDrag: (file, art) => need(platform.startDrag)(file, art),
    }
    queue.subscribe((event) => {
      push(event)
      if (event.type === 'snapshot') {
        notifications.consume(event.snapshot)
        recorder.consume(ownJobs(event.snapshot))
        personal?.consume(event.snapshot)
        const ids = event.snapshot.jobs.map((job) => job.id)
        const signature = ids.join('|')
        if (signature !== retainedIds) {
          retainedIds = signature
          retain(ids)
        }
      } else if (event.type === 'progress') notifications.consumeProgress(event.progress)
    })
    const updates = platform.updates?.({
      channel: queue.snapshot().settings.updateChannel,
      hasDownloads: () => queue.snapshot().jobs.some((job) => isActive(job.status)),
      onReady: (version) => recorder.updateReady(version),
    })
    const ids = () => queue.snapshot().jobs.map((job) => job.id)
    const dropThumbnails = async (
      before: string[],
      work: Promise<Snapshot>,
      /** "Remove from history" sent with an undoId: how long the artwork waits, and how the entries come back. */
      undoId?: unknown,
    ) => {
      // the entries as they are now, so Undo can bring them back whole (only finished ones: a paused or waiting download is not brought back)
      const saved = undoId ? queue.storedJobs() : []
      const snapshot = await work
      const kept = new Set(snapshot.jobs.map((job) => job.id))
      const gone = before.filter((id) => !kept.has(id))
      const back = saved.filter((job) => !kept.has(job.id))
      if (undoId && back.length && back.every((job) => job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled')) {
        // the artwork stays for a minute, the time the notice is on screen
        thumbnails.defer(gone, 60_000)
        undoShelf.record(undoId, async () => {
          thumbnails.keep(gone)
          const count = await queue.restoreJobs(back, before)
          return {done: count, failed: back.length - count}
        })
        return snapshot
      }
      await Promise.all(gone.map((id) => thumbnails.remove(id).catch(() => {})))
      return snapshot
    }

    /** Runs a request as its caller, so the downloads it creates carry the right owner, and answers with what the caller may see. */
    async function handle(request: Request, caller: Caller): Promise<unknown> {
      // a person's own spaces exist before their first request is answered
      await welcomeTo(caller.personId)
      // what is hidden from a person is swapped for an id that exists nowhere, so every operation answers as for an unknown one
      const see = personalizer.visibility(caller)
      const guarded = see.restricted && request && typeof request === 'object' ? guardRequest(request, {visibility: see, collection: (id) => index.collectionList().find((one) => one.id === id)}) : undefined
      const answer = await asPerson(stampFor(caller.personId, primaryPersonId()), () => handleAs(guarded?.request ?? request, caller))
      return personalizer.personalize(guarded ? guarded.restore(answer) : answer, caller) ?? null
    }

    async function libraryRequest(request: Request, caller: Caller): Promise<unknown> {
      const view = personalizer.view(caller)
      const deps = isPrimary(caller) ? libraryDeps : {...libraryDeps, artists: (await mine(caller)).artists}
      const see = personalizer.visibility(caller)
      let answer = await handleLibraryRequest(request, deps, view)
      if (request.op === 'librarySearchLyrics' && Array.isArray(answer)) answer = answer.filter((id) => see.seesId(id))
      if (request.op === 'libraryState' || request.op === 'libraryResync' || request.op === 'libraryScan') librarySeq = (answer as LibrarySnapshot).seq ?? librarySeq
      if (view.personal) tellPerson(request, answer, caller)
      return answer
    }

    /** The caller's own activity list and followed artists: the host's for the primary person, opened on demand for anyone else. */
    const mine = async (caller: Caller): Promise<{activity: ActivityStore; artists: ArtistFollowing}> => {
      if (isPrimary(caller)) return {activity, artists}
      if (!personal) throw new Error('This is not available here.')
      return personal.forPerson(caller.personId)
    }

    /** A person's own favorite, play or playlist change reaches that person only (the shared library did not change). */
    function tellPerson(request: Request, answer: unknown, caller: Caller) {
      if (request.op === 'libraryUndo') {
        const library = personalizer.personalize({...index.snapshot(), seq: librarySeq}, caller)
        if (library) push({type: 'library', library}, caller.personId)
        return
      }
      const change = personalizer.changeOf(request, answer)
      if (change) push(personalizer.personalDelta(caller, change, librarySeq), caller.personId)
    }

    async function serverSettings(patch: unknown): Promise<Snapshot> {
      const snapshot = await queue.updateSettings(patch)
      void updates?.setChannel(snapshot.settings.updateChannel).catch(() => {})
      return snapshot
    }

    /** The primary person changes the server's settings; anyone else keeps the personal ones, and only an owner may change the rest. */
    async function updateSettings(request: unknown, caller: Caller): Promise<Snapshot> {
      const patch = cleanSettingsPatch(ruleDeps, request, caller.personId, personalizer.visibility(caller))
      if (isPrimary(caller)) return serverSettings(patch)
      const {personal, server} = splitPatch(patch)
      const serverKeys = Object.keys(server).length > 0
      if (serverKeys && caller.role !== 'owner') throw new Error('Only an owner can change this.')
      personalizer.prefs(caller).apply(personal)
      return serverKeys ? serverSettings(server) : queue.snapshot()
    }

    async function handleAs(request: Request, caller: Caller): Promise<unknown> {
      if (!request || typeof request !== 'object' || typeof request.op !== 'string') throw new Error('Invalid request.')
      if (platform.guardLinks) await guardRequestLinks(request)
      assertMayAct(request, caller, primaryPersonId(), queue)
      if (request.op.startsWith('copies')) {
        if (folderBoot) return folderBoot.handleCopies(request.op, request.copies ?? {})
        if (request.op === 'copiesState') return {available: false, places: [], rows: [], review: [], reviewMore: 0, syncing: false}
        throw new Error('Unknown operation.')
      }
      if (request.op.startsWith('devices')) {
        if (folderBoot) return folderBoot.handleDevices(request.op, request.devices ?? {})
        return unavailableState('Devices need the Keepfin folder.')
      }
      if (request.op === 'whereState' || request.op === 'whereItem') {
        // the places list counts the whole library and names its spaces: a member gets the "nothing here" answer
        if (request.op === 'whereState' && caller.role !== 'owner') return {available: false, places: [], singles: []}
        if (folderBoot) return folderBoot.handleWhere(request.op, request.id)
        return request.op === 'whereItem' ? {places: []} : {available: false, places: [], singles: []}
      }
      if (request.op.startsWith('server')) {
        if (folderBoot && !options.libraries) return folderBoot.handleServer(request.op, request.server ?? {}, request.combine)
        throw unavailable()
      }
      if (request.op.startsWith('combine')) {
        if (folderBoot) return folderBoot.handleCombine(request.op, request.combine ?? {})
        return emptyCombineState('Combining libraries needs the Keepfin folder.')
      }
      if (request.op.startsWith('storage') || request.op.startsWith('setup')) {
        // The renderer nests the arguments in `storage`; the desktop smoke sends them flat. Both reach the service.
        if (folderBoot) return folderBoot.handle(request.op, {...(request as unknown as StorageArgs), ...(request.storage ?? {})})
        if (request.op === 'storageState') return flagOffState
        throw new Error('Unknown operation.')
      }
      switch (request.op) {
        case 'thumbnail':
          return thumbnails.get(queue.thumbnailSource(request.id, request.url), request.id)
        case 'activityList':
          return (await mine(caller)).activity.list()
        case 'activityRead': {
          const read = request.read
          if (read !== 'all' && !(Array.isArray(read) && read.length <= 500 && read.every((id) => typeof id === 'string' && id.length <= 200)))
            throw new Error('Invalid request.')
          const store = (await mine(caller)).activity
          store.markRead(read)
          return store.snapshot()
        }
        case 'activityRemove': {
          if (typeof request.id !== 'string' || !request.id || request.id.length > 200) throw new Error('Invalid request.')
          const store = (await mine(caller)).activity
          store.remove(request.id)
          return store.snapshot()
        }
        case 'notificationState':
          return notifications.snapshot()
        case 'notificationConfigure':
          return notifications.configure(request.notifications)
        case 'notificationTest':
          return notifications.test()
        case 'notificationSettings':
          if (process.platform !== 'win32') throw new Error('Open notification settings in your operating system.')
          await need(platform.openExternal)('ms-settings:notifications')
          return notifications.snapshot()
        case 'openReleaseLink': {
          const url = new URL(request.url!)
          if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 4096)
            throw new Error('Only public HTTPS links are allowed in release notes.')
          await need(platform.openExternal)(url.href)
          return null
        }
        case 'openSupportLink': {
          const target = supportLink(request.id)
          if (!target) throw new Error('Unknown support link.')
          await need(platform.openExternal)(target)
          return null
        }
        case 'windowScale': {
          const scale = Number(request.scale)
          if (!Number.isFinite(scale) || scale < 80 || scale > 140) throw new Error('Unknown scale.')
          platform.windowScale?.(scale)
          return null
        }
        case 'signInState':
        case 'signInOpen':
        case 'signInRemove':
          if (signIns && request.op !== 'signInOpen') return ownSignIns(request.op, request, caller)
          return handleSignIn(request.op, request, {
            store: signInStore,
            open: need(signInWindow).open,
            clear: need(signInWindow).clear,
          })
        case 'spaceSave':
          return saveSpace(ruleDeps, request.spaceDef, caller.personId, personalizer.visibility(caller))
        case 'spaceReorder':
          return reorderSpaces(ruleDeps, request.ids, caller.personId, personalizer.visibility(caller))
        case 'spaceAccess':
          shareSpace(ruleDeps, request.id, request.access, caller.personId, personalizer.visibility(caller))
          return queue.snapshot()
        case 'startOverResult':
          return takeStartOverResult()
        case 'startOver': {
          const starter = need(platform.startOver)
          if (startingOver) throw new Error('Keepfin is already starting over.')
          const profiles = await loadProfiles(userData).catch(() => undefined)
          const profileFolder = profiles?.profiles.find((profile) => profile.id === profiles.current)?.folder
          // Refuses (nothing touched) when a folder deletion is asked for and the folder is not safely a Keepfin folder.
          const plan = await planStartOver({userData, deleteFolder: request.deleteFolder === true, profileFolder, home: platform.paths.home})
          startingOver = true
          try {
            followEngine?.stop()
            for (const job of queue.snapshot().jobs) if (isActive(job.status)) await queue.pause(job.id).catch(() => {})
            await launchHelper({plan, pid: starter.pid, execPath: starter.execPath, relaunch: starter.relaunch})
          } catch (error) {
            startingOver = false
            if (folderBoot?.live) followEngine?.start()
            throw error
          }
          // Let the answer reach the window, then close; before-quit flushes and closes everything, the helper waits for the exit.
          setTimeout(() => platform.quit(), 300)
          return null
        }
        case 'updateState':
        case 'updateCheck':
        case 'updateDownload':
        case 'updateCancel':
        case 'updateInstall':
        case 'updateReleases':
        case 'updateNotes':
          return need(updates).action(request.op)
        case 'state':
          return queue.snapshot()
        case 'inspect':
          return queue.inspect(request.url, request.inspectionId)
        case 'cancelInspection':
          return queue.cancelInspection(String(request.inspectionId))
        case 'enqueue':
          // connected to a server: it downloads while it is reachable (a music video or playlist add stays here)
          if (!request.videoId && !request.joinPlaylist && (await folderBoot?.serverEnqueue({url: String(request.url), format: request.format, options: request.options ?? defaultsOf(caller)?.options, space: request.space}, queue.getSettings().downloadHereWithServer === true))) return queue.snapshot()
          return queue.enqueue(request.url, request.format, request.options ?? defaultsOf(caller)?.options, request.space, request.videoId, request.joinPlaylist)
        case 'findMusicVideo':
          return queue.findMusicVideoOf(request.url)
        case 'cancel':
          return queue.cancel(request.id)
        case 'pause':
          return queue.pause(request.id)
        case 'resume':
          return queue.resume(request.id)
        case 'retry':
          return queue.retry(request.id)
        case 'saveAgain':
          return queue.saveAgain(request.id)
        case 'moveUp':
          return queue.moveUp(request.id)
        case 'remoteJobAllow':
          return queue.allowRemote(request.id)
        case 'remoteJobDecline':
          return queue.declineRemote(request.id)
        case 'startDiscovery':
          return queue.startDiscovery(request.url, request.inspectionId)
        case 'discoveryState':
          return queue.discoveryState(request.inspectionId)
        case 'discoveryMore':
          return queue.discoveryMore(request.inspectionId)
        case 'cancelDiscovery':
          return queue.cancelDiscovery(request.inspectionId)
        case 'enqueueDiscovered':
          return queue.enqueueDiscovered(
            request.inspectionId,
            request.urls,
            request.preset ?? defaultsOf(caller)?.defaultPreset,
            request.options ?? defaultsOf(caller)?.options,
            request.grouped,
            request.space,
            request.keepInSync,
            request.findVideo,
            request.joinPlaylist,
          )
        case 'pauseGroup':
          return queue.pauseGroup(request.id)
        case 'resumeGroup':
          return queue.resumeGroup(request.id)
        case 'cancelGroup':
          return queue.cancelGroup(request.id)
        case 'retryGroup':
          return queue.retryGroup(request.id)
        case 'openGroupLink': {
          const url = new URL(queue.groupLink(request.id))
          if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web links can be opened.')
          await need(platform.openExternal)(url.href)
          return null
        }
        case 'setMusicChoice':
          return queue.setMusicChoice(request.url, request.musicChoice)
        case 'musicAlternates':
          return queue.musicAlternates(request.url, request.urls)
        case 'removeFailed':
          return dropThumbnails(ids(), queue.removeFailed(request.id), request.undoId)
        case 'removeGroup':
          return dropThumbnails(ids(), queue.removeGroup(request.id), request.undoId)
        case 'clear':
          return dropThumbnails(ids(), queue.clear((job) => mayActOn(job, caller, primaryPersonId())), request.undoId)
        case 'remove':
          return dropThumbnails(ids(), queue.remove(request.id), request.undoId)
        case 'deleteFile': {
          // the file is in a space: deleting it takes the right to delete there, whoever started the download
          const file = queue.job(request.id).file
          const entry = file ? index.entryAt(file) : undefined
          if (entry && !personalizer.visibility(caller).mayIn(entry.space, 'manage')) throw new Error(NOT_ALLOWED)
          return dropThumbnails(ids(), queue.deleteFile(request.id))
        }
        case 'updateSettings':
          return updateSettings(request.settings, caller)

        case 'importCookies': {
          const file = await need(platform.pickCookiesFile)()
          return file === undefined ? queue.snapshot() : queue.importCookies(file)
        }
        case 'clearCookies':
          return signIns && !isPrimary(caller) ? clearOwnSignIns(caller) : queue.clearCookies()
        case 'chooseFolder': {
          if (request.space !== undefined) {
            // Space editor: only pick a folder; the space is saved through spaceSave.
            const current = typeof request.text === 'string' && path.isAbsolute(request.text) ? request.text : undefined
            const picked = await need(platform.pickFolder)(current ?? queue.getSettings().outDir)
            return picked === undefined ? null : {path: picked}
          }
          const folder = await need(platform.pickFolder)(queue.getSettings().outDir)
          return folder === undefined ? queue.snapshot() : queue.updateSettings({outDir: folder})
        }
        case 'engineState':
          return queue.engineState()
        case 'engineUpdate':
          return queue.engineUpdate()
        case 'open':
        case 'reveal': {
          // A history entry saved before file names were read as UTF-8 may point at a damaged name; relink it first.
          if (request.id) await queue.repairJobFile(request.id)
          const job = queue.job(request.id)
          if (job.status !== 'completed' || !job.file) throw new Error('This file is not ready yet.')
          await fs.access(job.file).catch(() => {
            throw new Error('The file is no longer at its saved location.')
          })
          if (request.op === 'reveal') need(platform.showInFolder)(job.file)
          else {
            const failure = await need(platform.openPath)(job.file)
            if (failure) throw new Error(failure)
          }
          return null
        }
        default:
          // a person at their limit imports nothing new into a space
          if (request.op === 'libraryImport' && typeof request.space === 'string') checkRoom(caller.personId, request.space, 'upload')
          if (libraryOperations.has(request.op)) return libraryRequest(request, caller)
          throw new Error('Unknown operation.')
      }
    }

    const resolver: MediaResolver = {
      item: (id) => index.lookup(id)?.path,
      art: (id) => (index.lookup(id) ? index.artPath(id) : undefined),
      sub: (id, n) => index.lookup(id)?.subPaths?.[n],
      job: (id) => {
        const job = queue.snapshot().jobs.find((item) => item.id === id)
        return job?.status === 'completed' && job.file ? job.file : undefined
      },
      prepared: (id) => (index.lookup(id) ? cache.path(id) : undefined),
      video: (id) => index.videoFile(id),
      peer: (id) => folderBoot?.peerSource(id),
    }

    return {
      handle,
      jobs: options.people ? hostJobs({queue, as: (personId, work) => asPerson(stampFor(personId, primaryPersonId()), work), defaultOptions: (personId) => defaultsOf({personId, role: 'person'})?.options}) : undefined,
      media: (request, caller) => {
        const allowed = !caller || mayOpenMedia(request.url, {visibility: personalizer.visibility(caller), caller, primaryPersonId: primaryPersonId(), job: (id) => queue.snapshot().jobs.find((one) => one.id === id)})
        if (!allowed) return Promise.resolve(notFound())
        return browserPlayback && request.url.startsWith(HLS_PREFIX) ? browserPlayback.respond(request) : respondToMedia(request, resolver)
      },
      mediaName: async (kind, id) => {
        if (kind === 'peer') return resolver.peer?.(id)?.name
        const file = kind === 'item' || kind === 'job' ? await resolver[kind](id) : undefined
        return file ? path.basename(file) : undefined
      },
      importCookiesFile: async (file, caller) => {
        if (!signIns || !caller || isPrimary(caller)) {
          const snapshot = await queue.importCookies(file)
          if (signIns && caller) options.log?.('info', 'people', `sign-ins imported by "${nameOf(caller.personId)}": ${signIns.names(caller.personId).join(', ') || 'no site recognised'}`)
          return snapshot
        }
        const sites = signIns.save(caller.personId, await fs.readFile(file, 'utf8'))
        signInsChanged(caller.personId, `sign-ins imported by "${nameOf(caller.personId)}": ${sites.join(', ') || 'no site recognised'}`)
        return signIns.state(caller.personId)
      },
      signInsChanged: () => queue.invalidateMetadata('Sign-ins changed. Inspect the link again.'),
      checkRoom: (space, caller, bytes) => checkRoom(caller.personId, space, 'upload', bytes),
      snapshot: () => queue.snapshot(),
      spaceFolder: (spaceId, caller) => {
        // an upload needs the right to add to the space
        const space = !caller || personalizer.visibility(caller).mayIn(spaceId, 'add') ? index.space(spaceId) : undefined
        return space?.type === 'folder' && space.folder ? space.folder : undefined
      },
      importUploaded: async (space, file, subfolder, caller) => {
        if (!personalizer.visibility(caller).mayIn(space, 'add')) throw new Error('Choose a space to add this file to.')
        checkRoom(caller.personId, space, 'upload')
        return asPerson(stampFor(caller.personId, primaryPersonId()), () => importUpload(libraryDeps, {space, file, subfolder}))
      },
      welcome: welcomeTo,
      libraryUsage: () => Object.fromEntries(usageByPerson(ruleDeps)),
      removeLibrary: async (personId, choice, to) => {
        await personLibraries?.ensure(to)
        const removed = await removeLibrary(ruleDeps, personId, choice, to)
        if (personLibraries) {
          // the spaces now belong to [to]: what they hold moves to [to]'s library
          if (choice === 'move') await personLibraries.moveToOwners(() => index.flush())
          // what their library still holds (their own playlists) goes with them; then it is closed and marked removed (its records stay on disk)
          for (const list of index.collectionList()) if (personLibraries.ownsList(personId, list)) index.deleteCollection(list.id)
          await index.flush()
          const closed = await personLibraries.retire(personId)
          // their folder held their library's records, which are gone with it when the files are
          if (closed && choice === 'delete') {
            const media = folderBoot?.root
            if (media) await forgetPersonFolder(media, personId)
          }
          everyoneAgain()
        }
        return removed
      },
      forgetPerson: async (personId) => void (await personal?.forget(personId)),
      sync: personLibraries && folderBoot?.persistence ? hostSync({libraries: personLibraries, primary: folderBoot.persistence as LibrarySession, isPrimary: (id) => id === primaryPersonId(), spaces: () => index.spaces(), ownerOf: (id) => spaceAccess.ownerOf(id), limitOf: options.limitOf, usedBy, flush: () => index.flush()}) : undefined,
      personalize: (value, caller) => personalizer.personalize(value, caller),
      start: () => {
        // The window and shortcuts always carry the Keepfin icon, and an icon picked in an earlier version is put back once.
        const earlierIcon = queue.snapshot().settings.appIcon
        const changed = earlierIcon !== ''
        const applied = platform.applyIcon?.(changed)
        if (applied && (changed || applied.shortcutsFailed)) push({type: 'appIcon', shortcutsFailed: applied.shortcutsFailed})
        if (changed) void queue.updateSettings({appIcon: ''}).catch(() => {})
        // Behind the first-start and setup screens nothing scans or writes the old library.
        if (!folderBoot || folderBoot.live) {
          // music video looks that never ran before Keepfin closed run once the library knows its songs
          void index.scan().then(() => queue.resumeVideoLooks(), () => queue.resumeVideoLooks())
          follow.start()
        }
        notifications.consume(queue.snapshot())
      },
      close,
    }
  }
}
