// The Keepfin Server's Platform: what the host needs, filled from plain Node in a container (no Electron, no windows, no dialogs).
import {randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {Platform} from '../../packages/engine/platform.js'
import {createKeepfinFolder, openKeepfinFolder, type KeepfinFolder} from '../../packages/engine/store/keepfinFolder.js'
import {StoreLibrary} from '../../packages/engine/store/persistence.js'
import {createFirstProfile, defaultProfileName, ensureProfileDir, loadProfiles, pickColor, profileDir} from '../../packages/engine/store/profiles.js'
import {boundedThumbnail} from '../../packages/engine/thumbnail-image.js'
import {fileSecretBox} from './secrets.js'

export type ServerEnv = {
  config: string
  media: string
  version: string
  /** Called by relaunch and quit; main.ts closes the host and exits, and the container's restart policy starts it again. */
  exit?: () => void
}

export function serverPlatform(env: ServerEnv): Platform {
  const box = fileSecretBox(path.join(env.config, 'server', 'secret.key'))
  const exit = () => env.exit?.()
  return {
    paths: {userData: env.config, music: env.media, videos: env.media, downloads: env.media, home: env.media},
    appVersion: env.version,
    packaged: true,
    tools: {execPath: process.execPath, electron: false},
    resizeImage: (image) => (boundedThumbnail(image.bytes) ? image : undefined),
    secretBox: box,
    signInVault: {available: () => true, encrypt: (text) => box.encrypt(text), decrypt: (data) => box.decrypt(data)},
    // The first-start folder choice is skipped by ensureMediaFolder; this answers any later ask the same way.
    pickFolder: async () => env.media,
    trash: (file) => fs.rm(file, {force: true}),
    notifications: {supported: false, show: () => {}, progress: () => {}},
    focused: () => false,
    metered: async () => false,
    guardLinks: process.env.KEEPFIN_ALLOW_LOCAL_LINKS !== '1',
    relaunch: exit,
    quit: exit,
  }
}

/**
 * Makes the media root the Keepfin folder on the first start, so the setup screen that asks for a folder never shows.
 * It does what the setup window's commit does for a fresh install (no old library to bring in): create the folder,
 * then write profiles.json last. Safe to call on every start.
 */
export async function ensureMediaFolder(env: {config: string; media: string; version?: string}): Promise<void> {
  const library = new StoreLibrary({deviceDir: env.config, newId: randomUUID, now: Date.now, appVersion: env.version})
  const existing = await loadProfiles(env.config)
  if (existing) {
    // A data folder made before the default spaces were seeded gets them now.
    const profile = existing.profiles.find((entry) => entry.id === existing.current)
    const opened = profile && (await openKeepfinFolder(profile.folder))
    if (profile && opened && opened.ok) {
      await library.repairDefaults(opened.folder, profile.actorId)
      await listEveryFileOnce(library, env.config, opened.folder, profile.actorId)
    }
    return
  }
  let opened = await openKeepfinFolder(env.media)
  if (!opened.ok) {
    if (opened.reason !== 'missing' && opened.reason !== 'not-a-keepfin-folder') throw new Error(`The media folder cannot be used (${opened.reason}).`)
    await createKeepfinFolder(env.media, {libraryId: randomUUID(), replicaId: randomUUID(), now: new Date().toISOString()})
    opened = await openKeepfinFolder(env.media)
    if (!opened.ok) throw new Error('The Keepfin folder could not be created in the media folder.')
  }
  const id = randomUUID()
  const actorId = randomUUID()
  // Same as the setup window's fresh start: the library gets Downloads, Music and Videos under the folder, then the profile is written last.
  await library.create(opened.folder, actorId)
  await ensureProfileDir(env.config, id)
  await fs.writeFile(path.join(profileDir(env.config, id), 'storage.json'), JSON.stringify({musicShortcut: false}))
  await createFirstProfile(env.config, {
    id,
    name: defaultProfileName({username: () => os.userInfo().username}),
    color: pickColor(0),
    folder: opened.folder.root,
    libraryId: opened.folder.libraryId,
    actorId,
    now: new Date().toISOString(),
  })
  await listEveryFileOnce(library, env.config, opened.folder, actorId)
}

/** A home server is usually pointed at an existing collection, so the default folders list every file in them; done once, so a later "off" stays off. */
async function listEveryFileOnce(library: StoreLibrary, config: string, folder: KeepfinFolder, actorId: string): Promise<void> {
  const marker = path.join(config, 'server', 'list-every-file')
  if (await fs.stat(marker).then(() => true, () => false)) return
  await library.setScanFolder(folder, actorId, ['downloads', 'music', 'videos', 'photos'])
  await fs.mkdir(path.dirname(marker), {recursive: true})
  await fs.writeFile(marker, '')
}
