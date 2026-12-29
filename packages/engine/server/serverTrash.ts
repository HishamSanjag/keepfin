// Files of items another device deleted: this PC's copy goes to the Keepfin trash with the record a local delete writes (item.json),
// so the Trash page can restore it complete. The record's entry is the store's own projection of the deleted item. Once per item per run.
import fs from 'node:fs/promises'
import path from 'node:path'
import type {SyncViews} from '../../shared/core/sync.js'
import {isInside} from '../library/index.js'
import {toKeepfinTrash} from '../library/files.js'
import {projectEnv, projectItem} from '../store/mapping.js'
import {fold, resolvePlacement} from '../store/device.js'

type View = Pick<SyncViews, 'items' | 'placements' | 'spaces' | 'sets'>

/** Moves the files of deleted items into the trash; [done] holds the items already looked at. Returns the files moved. */
export async function trashDeletedFiles(root: string, views: View, done: Set<string>, log?: (line: string) => void): Promise<number> {
  const files = (id: string) => Object.values(views.placements[id] ?? {}).filter((p): p is string => typeof p === 'string').map((p) => ({placement: p, file: resolvePlacement(p, root, [])})).filter((f): f is {placement: string; file: string} => !!f.file)
  let live: Set<string> | undefined
  let env: ReturnType<typeof projectEnv> | undefined
  const favourites = new Set(views.sets.favourites ?? [])
  const noArt = {artPath: async () => undefined}
  let moved = 0
  for (const item of views.items) {
    if (item.status !== 'deleted' || done.has(item.id)) continue
    done.add(item.id)
    live ??= new Set(views.items.filter((i) => i.status !== 'deleted').flatMap((i) => files(i.id).map((f) => fold(f.file))))
    env ??= projectEnv({spaces: views.spaces, profile: {}}, {replicaId: 'here', root, linked: {}, items: {}, collections: {}, art: new Set()})
    for (const {placement, file} of files(item.id)) {
      const inside = isInside(root, file) && !isInside(path.join(root, '.keepfin'), file)
      if (!inside || live.has(fold(file)) || !(await fs.stat(file).then((s) => s.isFile(), () => false))) continue // another item still uses it
      try {
        const entry = projectItem(item, {here: placement}, favourites.has(item.id), views.sets[`tags:${item.id}`], env)
        await toKeepfinTrash(noArt, entry, root)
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
