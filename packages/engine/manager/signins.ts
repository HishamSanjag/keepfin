// Which sign-in an engine request uses. On the desktop (and for the first person on a server) it is the queue's own cookies
// setting; for anyone else on a server it is only their own sign-ins, plus the server's when an owner allowed it.
import type {Settings} from '../../shared/contracts.js'
import type {SignInSource} from '../../shared/core/signin.js'
import type {CookieSource} from '../../shared/policy.js'
import {findSignIns, withSignIn} from '../signin/auto.js'
import type {ManagerOptions} from '../manager.js'
import {currentOwner} from './actor.js'

export class QueueSignIns {
  constructor(
    private readonly options: ManagerOptions,
    private readonly settings: () => Settings,
    /** The first person's imported cookies file, when there is one. */
    private readonly file: () => string | undefined,
  ) {}

  /** The person acting, when they are not the first person of a server. */
  private member(): string | undefined {
    return this.options.people ? currentOwner() : undefined
  }

  source(url?: string): CookieSource | undefined {
    const member = this.member()
    if (member !== undefined) return this.options.people?.cookiesFor?.(member, url)
    const {mode, browser} = this.settings().cookies
    const file = this.file()
    if (mode === 'file' && file) return {file}
    if (mode === 'browser' && browser) return {browser}
    return
  }

  /** What the engine needs for one request: settings, the acting person's cookies, the abort signal. */
  context(signal?: AbortSignal, guarded = false, url?: string) {
    return {settings: this.settings(), cookies: this.source(url), signal, ...(guarded && this.options.remote ? {guard: this.options.remote.guard} : {})}
  }

  /** One engine request, signed out first; a site that then asks for a sign-in gets one try with a sign-in Keepfin can use (see signin/auto.ts). */
  withSignIn<T>(url: string, signal: AbortSignal | undefined, first: SignInSource | undefined, run: (cookies?: CookieSource) => Promise<T>) {
    return withSignIn({
      url,
      signal,
      first,
      run,
      // a browser on the server is never another person's sign-in
      autoOn: this.settings().autoSignIn && this.member() === undefined,
      manual: !!this.source(url),
      find: this.options.signIns ?? findSignIns,
    })
  }
}
