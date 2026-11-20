// A file whose item was deleted on another device goes to the Keepfin trash like a local delete (`.keepfin/trash/<item id>/`, purged
// after 30 days by purgeKeepfinTrash): it is never destroyed, even when only this computer held it.
import fs from 'node:fs/promises'
import path from 'node:path'
import {copyVerified, keepfinTrashDir, uniquePath} from './files.js'

/** Moves [file] into the trash folder of [itemId]; returns where it went. */
export async function moveToKeepfinTrash(root: string, itemId: string, file: string): Promise<string> {
  const dir = await uniquePath(keepfinTrashDir(root), itemId)
  await fs.mkdir(dir, {recursive: true})
  const target = path.join(dir, path.basename(file))
  try {
    await fs.rename(file, target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') {
      await fs.rm(dir, {recursive: true, force: true}).catch(() => undefined)
      throw error
    }
    await copyVerified(file, target)
    await fs.rm(file, {force: true})
  }
  return target
}
