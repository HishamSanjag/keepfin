// "Cookies changed" counters: one for everyone and one per person, so a change to one person's sign-ins fences only their work.
// The first person (no owner id) has a counter of their own like everyone else.
export class Epochs {
  private shared = 0
  private own = new Map<string, number>()

  /** The value to remember when work starts and compare when it ends (it only ever grows). */
  of(owner?: string): number {
    return this.shared + (this.own.get(owner ?? '') ?? 0)
  }

  /** A change that concerns everyone (the proxy, settings, the server's sign-ins). */
  bumpAll(): void {
    this.shared++
  }

  /** A change to one person's sign-ins. */
  bumpPerson(owner?: string): void {
    this.own.set(owner ?? '', (this.own.get(owner ?? '') ?? 0) + 1)
  }
}