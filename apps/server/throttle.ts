const WINDOW_MS = 15 * 60_000
const FREE_FAILURES = 5
const MAX_BLOCK_MS = 24 * 3600_000
const MAX_KEYS = 10_000

type Entry = {failures: number[]; blockedUntil: number; blockMs: number}

/** Slows down guessing: 5 failures in 15 minutes block a key for 15 minutes, doubling up to a day. Kept in memory. */
export class Throttle {
  private readonly now: () => number
  private readonly entries = new Map<string, Entry>()

  constructor({now}: {now?: () => number} = {}) {
    this.now = now ?? Date.now
  }

  allow(key: string): boolean {
    return (this.entries.get(key)?.blockedUntil ?? 0) <= this.now()
  }

  /** Milliseconds until the key may try again (0 when it may now). */
  retryAfterMs(key: string): number {
    return Math.max(0, (this.entries.get(key)?.blockedUntil ?? 0) - this.now())
  }

  fail(key: string): void {
    const now = this.now()
    const entry = this.entries.get(key) ?? {failures: [], blockedUntil: 0, blockMs: WINDOW_MS / 2}
    this.entries.delete(key)
    entry.failures = entry.failures.filter((at) => now - at < WINDOW_MS)
    entry.failures.push(now)
    if (entry.failures.length >= FREE_FAILURES && entry.blockedUntil <= now) {
      entry.blockMs = Math.min(MAX_BLOCK_MS, entry.blockMs * 2)
      entry.blockedUntil = now + entry.blockMs
      entry.failures = []
    }
    this.entries.set(key, entry)
    while (this.entries.size > MAX_KEYS) this.entries.delete(this.entries.keys().next().value as string)
  }

  /** Takes back the latest failure (an attempt counted before its check turned out fine). */
  forgive(key: string): void {
    this.entries.get(key)?.failures.pop()
  }

  succeed(key: string): void {
    this.entries.delete(key)
  }
}
