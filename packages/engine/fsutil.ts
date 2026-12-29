import fs from 'node:fs/promises'
import path from 'node:path'

const transient = new Set(['EPERM', 'EBUSY', 'EACCES'])

/** A name as this system compares it: Windows and a Mac's usual disk do not tell names apart by case. */
export const foldCase = (name: string, platform: NodeJS.Platform = process.platform) =>
  // a Mac's other disks hand accented names back decomposed
  platform === 'darwin' ? name.normalize('NFC').toLowerCase() : platform === 'win32' ? name.toLowerCase() : name

/** The `._name` companions a Mac leaves on disks that cannot hold its file details. */
export const isAppleDouble = (name: string) => name.startsWith('._')

/** Whether a folder's listing holds nothing of the person's: Finder leaves a .DS_Store in folders it showed. */
export const emptyListing = (names: readonly string[]) => names.every((name) => name === '.DS_Store')

/** The volume that holds `file`: its drive on Windows; on a Mac the disk under /Volumes, or the system disk. */
export function volumeRoot(file: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return path.win32.parse(file).root
  return (platform === 'darwin' && /^\/Volumes\/[^/]+/.exec(file)?.[0]) || path.posix.parse(file).root
}

/** Whether `dir` is a whole drive or disk, not a folder on one. */
export const isVolumeRoot = (dir: string, platform: NodeJS.Platform = process.platform) => dir.replace(/(?<=.)\/+$/, '') === volumeRoot(dir, platform) || dir === volumeRoot(dir, platform)

/**
 * fs.rename that rides out Windows' brief locks: antivirus scanners and the search indexer
 * hold freshly written files for a moment, so an atomic temp → target rename can fail with
 * EPERM/EBUSY even though nothing is wrong. Retries for about a second, then rethrows.
 */
export async function renameWithRetry(from: string, to: string, attempts = 8): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await fs.rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= attempts || !code || !transient.has(code)) throw error
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt))
    }
  }
}
