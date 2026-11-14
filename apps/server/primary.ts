// The primary person: the first owner, whose downloads, favorites and playlists keep the server's own storage. Recorded once, never reassigned.
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'
import type {Accounts} from './accounts.js'

export class Primary {
  private readonly file: string
  private id: string | undefined

  constructor(dir: string) {
    this.file = path.join(dir, 'primary.json')
    const saved = readJson<{personId?: unknown}>(this.file, {}).personId
    this.id = typeof saved === 'string' && saved ? saved : undefined
  }

  get(): string | undefined {
    return this.id
  }

  /** Keeps the first id given; later ones are ignored. */
  record(personId: string) {
    if (this.id) return
    writeJsonAtomic(this.file, {version: 1, personId})
    this.id = personId
  }

  /** A data folder made before this file existed: its earliest owner is the primary person. */
  resolve(accounts: Accounts) {
    if (this.id) return
    const first = accounts
      .list()
      .filter((person) => person.role === 'owner')
      .sort((a, b) => a.created - b.created)[0]
    if (first) this.record(first.id)
  }
}
