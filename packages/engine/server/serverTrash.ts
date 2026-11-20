// Files of items another device deleted: this PC's copy goes to the Keepfin trash (never destroyed), once per item per run.
import fs from 'node:fs/promises'
import type {SyncViews} from '../../shared/core/sync.js'
import {moveToKeepfinTrash} from '../library/trashFile.js'
import {resolvePlacement} from '../store/device.js'

type View = Pick<SyncViews, 'items' | 'placements'>

/** Moves the files of deleted items out of the library; [done] holds the items already looked at. Returns the files moved. */
export async function trashDeletedFiles(root: string, views: View, done: Set<string>, log?: (line: string) => void): Promise<number> {
  const files = (id: string) => Object.values(views.placements[id] ?? {}).filter((p): p is string => typeof p === 'string').map((p) => resolvePlacement(p, root, [])).filter((f): f is string => !!f)
  let live: Set<string> | undefined
  let moved = 0
  for (const item of views.items) {
    if (item.status !== 'deleted' || done.has(item.id)) continue
    done.add(item.id)
    live ??= new Set(views.items.filter((i) => i.status !== 'deleted').flatMap((i) => files(i.id)))
    for (const file of files(item.id)) {
      if (live.has(file) || !(await fs.stat(file).then((s) => s.isFile(), () => false))) continue // another item still uses it
      try {
        await moveToKeepfinTrash(root, item.id, file)
        moved++
      } catch (error) {
        done.delete(item.id) // tried again on the next pass
        log?.(`could not move a deleted item's file to the trash: ${(error as Error).message}`)
      }
    }
  }
  if (moved) log?.(`${moved} file${moved === 1 ? '' : 's'} of items deleted elsewhere moved to the trash`)
  return moved
}
