import type {Permissions, Role} from './accounts.js'

/** Who may run an operation: everyone signed in, a person with one switch on, or the owner only. */
export type OpClass = 'everyone' | 'download' | 'upload' | 'owner'

const group = (cls: OpClass, ops: string) => ops.split(/\s+/).filter(Boolean).map((op) => [op, cls] as const)

/**
 * Every operation by name; prefixes below and anything not listed are owner only. What a person may do with a space or an item is
 * not decided here: it follows whose it is and how far it is shared (packages/engine/library/opRules.ts).
 */
export const OP_CLASSES: Readonly<Record<string, OpClass>> = Object.fromEntries([
  // reading and playing
  ...group('everyone', `state thumbnail libraryState libraryResync libraryDetails libraryPlayback libraryFavorite libraryLyrics
    libraryFindLyrics librarySearchLyrics songOfLink libraryCancel libraryUndo whereState whereItem deviceMusicState activityList activityRead activityRemove`),
  // playlists and following (reading and own lists)
  ...group('everyone', `collectionSave collectionDelete collectionExport collectionAdd collectionRemove collectionReorder collectionOpened
    playlistSave playlistDelete playlistExport followingState followingSeen`),
  // settings: a person changes their own; the host refuses the server's keys unless they are an owner
  ...group('everyone', 'updateSettings'),
  // your own library: organise, rename, tag, delete, trash, and your own spaces (the host checks whose each one is)
  ...group('everyone', `spaceSave spaceDelete spaceReorder spaceAccess libraryMove libraryRename libraryEditInfo libraryTag deleteFile libraryDeleteFile
    libraryRemoveMusicVideo libraryEraseTrashed libraryTrashList libraryTrashRestore libraryTrashErase libraryTrashEmpty`),
  // downloads: starting, steering and finding things to download
  ...group('download', `inspect cancelInspection enqueue findMusicVideo cancel pause resume retry saveAgain remove clear moveUp
    pauseGroup resumeGroup cancelGroup retryGroup removeGroup removeFailed setMusicChoice musicAlternates
    startDiscovery discoveryState discoveryMore cancelDiscovery enqueueDiscovered libraryFindMusicVideo libraryGetMusicVideo
    libraryPrepare libraryMatch downloadAnyway collectionFollow collectionCheck collectionReview followArtist unfollowArtist followingCheck keepRelease`),
  // your own site sign-ins (the host reads and changes only the caller's; the browser window to sign in stays the owner's)
  ...group('download', 'signInState signInRemove clearCookies'),
  // adding files
  ...group('upload', 'libraryImport libraryScan libraryAddFrom'),
  // the server's own machine and settings
  ...group('owner', `open reveal libraryOpen libraryReveal libraryDrag openGroupLink openReleaseLink openSupportLink windowScale systemAccent
    chooseFolder importCookies engineState engineUpdate notificationState notificationConfigure
    notificationTest notificationSettings updateNotes updateState updateCheck updateDownload updateCancel updateInstall updateReleases
    startOver startOverResult signInOpen remoteJobAllow remoteJobDecline deviceMusicEnable deviceMusicFolders deviceMusicScan deviceMusicUnhide libraryHide`),
])
/** Operation names that begin with these belong to the owner. */
export const OWNER_PREFIXES = ['storage', 'setup', 'devices', 'copies', 'combine', 'server'] as const

export function classOf(op: string): OpClass {
  if (Object.hasOwn(OP_CLASSES, op)) return OP_CLASSES[op]
  return 'owner'
}

export function authorize(person: {role: Role; permissions: Permissions} | undefined, op: string): boolean {
  if (!person) return false
  if (person.role === 'owner') return true
  const cls = classOf(op)
  if (cls === 'everyone') return true
  if (cls === 'owner') return false
  return person.permissions[cls] === true
}
