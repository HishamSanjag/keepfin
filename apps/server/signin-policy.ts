// Whether members may use the server's site sign-ins when they have none of their own for a site. Off until an owner turns it on.
import path from 'node:path'
import {readJson, writeJsonAtomic} from './files.js'

export class SignInPolicy {
  private shared: boolean

  constructor(private readonly dir: string) {
    this.shared = readJson<{membersMayUseServer?: unknown}>(this.file(), {}).membersMayUseServer === true
  }

  private file() {
    return path.join(this.dir, 'signins.json')
  }

  membersMayUseServer(): boolean {
    return this.shared
  }

  set(on: boolean): void {
    writeJsonAtomic(this.file(), {membersMayUseServer: on})
    this.shared = on
  }
}