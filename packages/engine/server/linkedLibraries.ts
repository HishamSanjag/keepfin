// Which person of a server each library on this device belongs to, so one person's library is never combined into another's.
import fs from 'node:fs/promises'
import path from 'node:path'

type Owner = {personId: string; personName?: string}
type Saved = Record<string, Record<string, Owner>>

export class LinkedLibraries {
  constructor(private readonly file: string) {}

  private async read(): Promise<Saved> {
    try {
      const saved = JSON.parse(await fs.readFile(this.file, 'utf8'))
      return saved && typeof saved === 'object' ? saved : {}
    } catch {
      return {}
    }
  }

  /** The person of that server this library was linked to, if it ever was. */
  async owner(serverId: string, libraryId: string): Promise<Owner | undefined> {
    const owner = (await this.read())[serverId]?.[libraryId]
    return owner && typeof owner.personId === 'string' ? owner : undefined
  }

  /** The library left the server: the note goes. */
  async forget(serverId: string, libraryId: string): Promise<void> {
    const saved = await this.read()
    if (!saved[serverId]?.[libraryId]) return
    delete saved[serverId][libraryId]
    const temporary = `${this.file}.tmp`
    await fs.writeFile(temporary, JSON.stringify(saved))
    await fs.rename(temporary, this.file)
  }

  async note(serverId: string, libraryId: string, owner: Owner): Promise<void> {
    const saved = await this.read()
    const known = saved[serverId]?.[libraryId]
    if (known?.personId === owner.personId && known.personName === owner.personName) return
    saved[serverId] = {...saved[serverId], [libraryId]: owner}
    await fs.mkdir(path.dirname(this.file), {recursive: true})
    const temporary = `${this.file}.tmp`
    await fs.writeFile(temporary, JSON.stringify(saved))
    await fs.rename(temporary, this.file)
  }
}

/** The refusal shown when a device's library is another person's on the server. */
export const someoneElsesLibrary = (owner: Owner) =>
  `This library is ${owner.personName ?? 'another person'}'s on this server, so Keepfin does not combine it with yours. It stays as it is. To use Keepfin as yourself on this device for now, open the server's web page.`
