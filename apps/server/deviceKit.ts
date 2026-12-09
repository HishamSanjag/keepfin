// A simulated device of a person for the failure scenarios: the app's own sign-in, sync loop and file step over a real folder and store,
// joined to a person's library on the real server stack. The server is switched off and on through the stack; the device reconnects by itself.
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {listSegments} from '../../packages/engine/net/segments.js'
import type {NetLibrary} from '../../packages/engine/net/types.js'
import {netLibraryFor} from '../../packages/engine/net/storeLibrary.js'
import {ServerAccount, type ServerConnection} from '../../packages/engine/server/serverAccount.js'
import {ServerFiles, type ServerFilesDeps} from '../../packages/engine/server/serverFiles.js'
import {ServerLink, type ServerStatus} from '../../packages/engine/server/serverLink.js'
import type {KeepfinStore} from '../../packages/engine/store/store.js'
import {ownOf} from './filesKit.js'
import {openDeviceStore, type Stack} from './stackKit.js'

const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}
export const MUSIC_SPACE = '6b8e1c10-2d3a-4f55-8a01-000000000002'
export const itemId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const sha = (bytes: Buffer | string) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

export async function until(check: () => boolean | Promise<boolean>, what: string, ms = 25_000): Promise<void> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await delay(30)
  }
  throw new Error(`timed out waiting for ${what}`)
}

export interface Device {
  name: string
  root: string
  store: KeepfinStore
  files: ServerFiles
  /** What a ServerFiles over this device needs besides the client and store (another keep choice in a test). */
  /** The library as the network layer sees it (a test runs a sync pass by hand). */
  lib: NetLibrary
  filesDeps: Pick<ServerFilesDeps, 'client' | 'lib' | 'store' | 'replicaId' | 'dbPath' | 'place'>
  link: ServerLink
  connection: ServerConnection
  status(): ServerStatus
  /** The clock this device's operations are stamped with (move it to give the device a wrong time). */
  clock: {t: number}
  /** A song with a real file in the person's music space. */
  put(n: number, title: string): Promise<void>
  rename(n: number, title: string): Promise<void>
  titleOf(n: number): string | undefined
  /** Titles of the items that are not deleted, sorted. */
  titles(): string[]
  /** Everything this device wrote to its store has gone out as segments. */
  flush(): Promise<void>
  /** Whether the file of an item exists on this device. */
  hasFile(title: string): boolean
  stop(): Promise<void>
}

/** Joins [stack]'s person [who] with a new device: the first pass brings their library, the link then runs by itself. */
export async function joinDevice(stack: Stack, base: string, name: string, who: {name: string; password: string} = stack.bob, start = true): Promise<Device> {
  const account = new ServerAccount({dir: path.join(base, name, 'app'), box})
  // the same name again is the same computer after an app restart: its sign-in is kept
  const connection = (await account.connection()) ?? (await account.connect(stack.url, name, who.name, who.password))
  const client = (await account.client())!
  const root = path.join(base, name, 'Keepfin')
  // real time, as the server's own operations are stamped with it
  const clock = {t: Date.now()}
  const store = await openDeviceStore(root, connection.libraryId, path.join(base, name, 'state'), () => (clock.t += 1))
  const lib = netLibraryFor(store, {libraryId: connection.libraryId, name: 'Library', root})
  const filesDeps = {client, lib, store, ...(await ownOf(root, path.join(base, name, 'state'), store))}
  const files = new ServerFiles(filesDeps)
  let status: ServerStatus = {state: 'offline'}
  const link = new ServerLink({client, library: () => lib, serverId: connection.serverId, afterPass: async (signal) => ({pending: (await files.run(signal)).pending}), onStatus: (s) => void (status = s), backoffMinMs: 50, backoffMaxMs: 200, heartbeatMs: 400})
  if (start) link.start()
  const space = () => store.views().spaces.find((row) => row.fields.kind === 'music')?.id ?? MUSIC_SPACE
  const device: Device = {
    name,
    root,
    store,
    files,
    filesDeps,
    lib,
    link,
    connection,
    clock,
    status: () => status,
    async put(n, title) {
      const bytes = Buffer.from(`song ${n} ${title}`.repeat(50))
      const rel = `Music/${title}.wav`
      fs.mkdirSync(path.join(root, 'Music'), {recursive: true})
      fs.writeFileSync(path.join(root, rel), bytes)
      await store.apply([
        {kind: 'item.add', body: {item: itemId(n), fields: {media: 'audio', title, space: space(), addedAt: 0}}},
        {kind: 'item.revise', body: {item: itemId(n), content: sha(bytes), size: bytes.length, parents: []}},
        {kind: 'item.place', body: {item: itemId(n), place: '00000000-0000-4000-8000-000000000900', path: rel}},
      ])
    },
    rename: (n, title) => store.apply([{kind: 'item.set', body: {item: itemId(n), field: 'title', value: title}}]),
    titleOf: (n) => {
      const found = store.views().items.find((i) => i.id === itemId(n))
      return found && found.status !== 'deleted' ? String(found.fields.title) : undefined
    },
    titles: () => store.views().items.filter((i) => i.status !== 'deleted').map((i) => String(i.fields.title)).sort(),
    flush: () => store.flush(),
    hasFile: (title) => fs.existsSync(path.join(root, 'Music', `${title}.wav`)),
    async stop() {
      await link.stop()
      client.close()
      await store.close().catch(() => undefined)
    },
  }
  return device
}

/** Every operation text in a folder's segments (the history), for "the other name is still in history". */
export async function historyOf(root: string): Promise<string> {
  const parts: string[] = []
  for (const segment of await listSegments(root)) parts.push(fs.readFileSync(segment.file, 'utf8'))
  return parts.join('\n')
}
