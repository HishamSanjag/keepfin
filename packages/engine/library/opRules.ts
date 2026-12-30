// What every operation does with the ids a person names, and how far they must reach in the space each one is in. One table: the
// guard (guard.ts) reads it for every request, and a test fails when an operation is missing, so a new one cannot skip the check.
import type {Request} from '../../shared/contracts.js'
import type {Standing} from '../../shared/visibility.js'

type Needs = Standing | ((request: Request) => Standing)

/** What an id names, and the standing it needs. */
type Target = {kind: 'item' | 'collection' | 'space'; needs: Needs}

export type Rule = {
  /** What the request's `id` names. */
  id?: Target
  /** What the request's `ids` name. */
  ids?: Target
  /** The request's `space` names a place to put things in: the standing needed there. */
  into?: Standing
  /** Who checks what the table cannot say: the steering rules for downloads, the space rules, the trash filter, or the server's owner-only list. */
  elsewhere?: 'jobs' | 'spaces' | 'trash' | 'owner'
}

const target = (kind: Target['kind'], needs: Needs): Target => ({kind, needs})
const item = (needs: Needs): Rule => ({id: target('item', needs)})
const items = (needs: Needs): Rule => ({ids: target('item', needs)})
const eitherItem = (needs: Needs): Rule => ({id: target('item', needs), ids: target('item', needs)})
const collection = (needs: Needs): Rule => ({id: target('collection', needs)})
const into = (needs: Standing): Rule => ({into: needs})
const elsewhere = (where: NonNullable<Rule['elsewhere']>): Rule => ({elsewhere: where})
const NONE: Rule = {}

/** "Add from" in copy mode leaves the original in its space, so looking is enough; anything else takes the item out of it. */
const movesOut: Needs = (request) => (request.op === 'libraryAddFrom' && request.addMode === 'copy' ? 'view' : 'manage')

const group = (rule: Rule, names: string): [string, Rule][] => names.split(/\s+/).filter(Boolean).map((name) => [name, rule])

export const OP_RULES: Readonly<Record<string, Rule>> = Object.fromEntries([
  // reading, playing, one item
  ...group(item('view'), 'libraryDetails libraryPlayback libraryLyrics libraryFindMusicVideo libraryPrepare whereItem libraryOpen libraryReveal libraryDrag'),
  ...group(eitherItem('view'), 'libraryFavorite'),
  ...group(items('view'), 'collectionAdd collectionRemove collectionReorder'),
  // changing an item
  ...group(item('manage'), 'libraryRename libraryEditInfo libraryFindLyrics libraryRemoveMusicVideo'),
  ...group(eitherItem('manage'), 'libraryDeleteFile'),
  ...group(items('manage'), 'libraryTag'),
  ...group(item('add'), 'libraryGetMusicVideo'),
  ...group(items('own'), 'libraryHide'),
  // putting things in a space
  [`libraryMove`, {ids: target('item', movesOut), into: 'add'}],
  [`libraryAddFrom`, {ids: target('item', movesOut), into: 'add'}],
  ...group(into('add'), 'libraryImport enqueue enqueueDiscovered libraryMatch'),
  // downloaded collections
  ...group(collection('manage'), 'collectionFollow'),
  ...group(collection('add'), 'collectionCheck collectionReview'),
  ...group(collection('view'), 'collectionOpened'),
  // spaces: only their owner changes them (the space rules check ownership and the id of a new one)
  ...group(elsewhere('spaces'), 'spaceSave spaceReorder'),
  ...group({id: target('space', 'own'), elsewhere: 'spaces'}, 'spaceDelete spaceAccess'),
  // the trash lists only what the person could delete themselves
  ...group(elsewhere('trash'), 'libraryTrashList libraryTrashRestore libraryTrashErase libraryTrashEmpty'),
  // downloads steer by who started them
  ...group(elsewhere('jobs'), `cancel pause resume retry saveAgain remove clear moveUp pauseGroup resumeGroup cancelGroup retryGroup removeGroup removeFailed openGroupLink downloadAnyway
    open reveal deleteFile thumbnail remoteJobAllow remoteJobDecline`),
  // names no item, collection or space
  ...group(NONE, `state inspect cancelInspection findMusicVideo setMusicChoice musicAlternates startDiscovery discoveryState discoveryMore cancelDiscovery
    libraryState libraryScan libraryCancel libraryResync deviceMusicState deviceMusicEnable deviceMusicFolders deviceMusicScan deviceMusicUnhide
    libraryUndo libraryEraseTrashed songOfLink librarySearchLyrics collectionSave collectionDelete collectionExport
    followingState followArtist unfollowArtist followingCheck followingSeen keepRelease playlistSave playlistDelete playlistExport
    updateSettings chooseFolder importCookies clearCookies engineState engineUpdate notificationState notificationConfigure notificationTest notificationSettings
    openReleaseLink updateNotes updateState updateCheck updateDownload updateCancel updateInstall updateReleases openSupportLink windowScale systemAccent
    activityList activityRead activityRemove startOver startOverResult signInState signInOpen signInRemove whereState`),
  // the server's own machine, copies, devices and storage belong to its owners (apps/server/permissions.ts)
  ...group(elsewhere('owner'), `storageState storagePickFolder storageInspectFolder storageCreate storageOpenExisting storageOverview storageOpenFolder storageCheckFiles
    storageSetMusicShortcut storageMoveCheck storageMoveRequest storageMoveStart storageMoveCancel setupInventory setupPlan setupStart setupAbandon setupReport setupSaveReport
    copiesState copiesPickFolder copiesCheckFolder copiesPreview copiesCancelPreview copiesAdd copiesAdopt copiesSync copiesPause copiesEdit copiesRemove copiesResolve copiesVersions
    copiesRestore copiesCleanup copiesCloudSignIn copiesCloudCancel copiesCloudWebdav copiesCloudFind copiesCloudAttach copiesCloudDisconnect copiesCloudRevoke
    devicesState devicesEnable devicesDisable devicesPairingOpen devicesPairingClose devicesQr devicesConnect devicesDecide devicesDismiss devicesRename devicesRemove
    devicesSyncNow devicesAccess devicesJoin devicesJoinCancel devicesOpenLibrary devicesShare devicesJob devicesJobDismiss devicesPlayFrom devicesFirewallAllow devicesWatch
    devicesWatchStop combineState combinePreview combineStart combinePause combineResume combineCancel combineSeparatePreview combineSeparate combineKeep
    serverConnect serverFind serverState serverSyncNow serverDisconnect serverCombinePreview serverCombineStart serverCombineCancel serverKeepSet serverAlwaysSet serverAddressAdd serverAddressRemove serverSharedState serverSharedItems serverSharedKeep serverSharedFavorite serverSharedAddToPlaylist serverJobAct serverHistory serverHistoryRemove serverJobPicture serverPause serverResume serverPauseInfo serverItemGet serverItemRemove serverFreeUp`),
])
