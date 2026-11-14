// The browser's one uploader, the pickers that feed it and the drop reader. Only used in server mode.
import {useSyncExternalStore} from 'react'
import {plural} from '../format'
import {librarySettings} from '../library/libStore'
import {can, getMe} from '../server'
import {toast} from '../toasts'
import {Uploader, type Candidate, type UploadItem} from './uploader'

const NO_PERMISSION = 'You don’t have permission to add files.'

function summary(items: UploadItem[], spaceName: (id: string) => string | undefined) {
  const added = items.reduce((sum, item) => sum + (item.added ?? 0), 0)
  const skipped = items.reduce((sum, item) => sum + (item.skipped ?? 0), 0)
  const failed = items.filter((item) => item.state === 'failed' || item.error).length
  const space = spaceName(items[0]?.space ?? '')
  const parts = [
    added ? `Added ${plural(added, 'file')}${space ? ` to ${space}` : ''}.` : '',
    skipped ? `${plural(skipped, 'file')} already in this space were skipped.` : '',
    failed ? `${plural(failed, 'file')} couldn’t be added.` : '',
  ].filter(Boolean)
  return {tone: failed ? ('error' as const) : added ? ('success' as const) : ('info' as const), message: parts.join(' ') || 'No new files were added.'}
}

const spaceNames = (id: string) => librarySettings()?.spaces.find((space) => space.id === id)?.name

export const uploader = new Uploader({
  fetch: (input, init) => fetch(input, {credentials: 'same-origin', ...init}),
  onIdle: (items) => {
    if (items.some((item) => item.state === 'done' || item.state === 'failed')) toast({key: 'uploads', ...summary(items, spaceNames)})
  },
})

export const useUploads = () => useSyncExternalStore(uploader.subscribe, uploader.getSnapshot)

/** Queues files for a space (nothing happens without the permission). */
export function uploadFiles(space: string, candidates: Candidate[]) {
  if (!can(getMe(), 'addFiles')) return toast({tone: 'info', message: NO_PERMISSION})
  uploader.add(space, candidates)
}

/** Opens the browser's own file or folder picker; the choice goes to [space]. */
export function pickAndUpload(space: string, kind: 'files' | 'folder') {
  const input = document.createElement('input')
  input.type = 'file'
  if (kind === 'folder') input.setAttribute('webkitdirectory', '')
  else input.multiple = true
  input.onchange = () => {
    const files = [...(input.files ?? [])]
    uploadFiles(space, files.map((file) => ({file, relativePath: kind === 'folder' ? file.webkitRelativePath : undefined})))
  }
  input.click()
}

const readEntries = (reader: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject))

async function walk(entry: FileSystemEntry, found: Candidate[]) {
  if (entry.isFile) {
    const file = await fileOf(entry as FileSystemFileEntry)
    found.push({file, relativePath: entry.fullPath.replace(/^\//, '')})
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    // readEntries hands back a few at a time until it returns none
    for (let batch = await readEntries(reader); batch.length; batch = await readEntries(reader)) for (const child of batch) await walk(child, found)
  }
}

/** The files of a drop, folders included. */
export async function filesFromDrop(transfer: DataTransfer): Promise<Candidate[]> {
  const found: Candidate[] = []
  const entries = [...transfer.items].map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => !!entry)
  if (!entries.length) return [...transfer.files].map((file) => ({file}))
  for (const entry of entries) await walk(entry, found)
  return found
}
