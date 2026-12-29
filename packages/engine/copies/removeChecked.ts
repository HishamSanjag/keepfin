// Freeing space without risk: a file leaves a device only after its own bytes, and another place's, were read and found right.
import path from 'node:path'
import {hashFile} from './hash.js'
import {latestManifest} from './manifest.js'
import {NameMap} from './names.js'

/** Whether the file still is the content the library knows. A file changed by hand or by another program is not. */
export async function isContent(file: string, contentId: string, signal?: AbortSignal): Promise<boolean> {
  return hashFile(file, {signal}).then((found) => found.contentId === contentId, () => false)
}

/** Reads the connected copies on drives and folders to see whether one holds a file right now. A disconnected drive or an account is no proof. */
export class CopyProof {
  private readonly known = new Map<string, {manifest: string; files: Map<string, string[]>; names: NameMap}>()

  constructor(private readonly mainRoot: string, private readonly folders: () => {id: string; root: string}[]) {}

  async holds(contentId: string, signal?: AbortSignal): Promise<boolean> {
    for (const {id, root} of this.folders()) {
      const copy = await this.open(id, root).catch(() => undefined)
      for (const file of copy?.files.get(contentId) ?? []) if (await isContent(path.join(root, ...copy!.names.physical(file).split('/')), contentId, signal)) return true
    }
    return false
  }

  private async open(id: string, root: string) {
    const manifest = await latestManifest(this.mainRoot, id)
    if (!manifest) return undefined
    const held = this.known.get(id)
    if (held?.manifest === manifest.file) return held
    const files = new Map<string, string[]>()
    for (const line of manifest.lines()) files.set(line.contentId, [...(files.get(line.contentId) ?? []), line.path])
    const next = {manifest: manifest.file, files, names: await NameMap.load(root)}
    this.known.set(id, next)
    return next
  }
}
