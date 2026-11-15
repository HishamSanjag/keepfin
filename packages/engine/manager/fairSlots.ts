// Which waiting download starts next when a slot is free: the person with the fewest running downloads goes first; between
// people with the same number, the one who started least recently (so a single slot still takes turns); within one person the
// queue keeps its own order. With one person this is simply the first waiting job.
type Owned = {owner?: string}

export class FairSlots {
  private readonly last = new Map<string | undefined, number>()
  private turn = 0

  /** [waiting] is in queue order; [running] holds the jobs already running. */
  pick<T extends Owned>(waiting: readonly T[], running: readonly Owned[]): T | undefined {
    const counts = new Map<string | undefined, number>()
    for (const job of running) counts.set(job.owner, (counts.get(job.owner) ?? 0) + 1)
    let best: T | undefined
    let bestCount = Infinity
    let bestTurn = Infinity
    for (const job of waiting) {
      const count = counts.get(job.owner) ?? 0
      const turn = this.last.get(job.owner) ?? -1
      if (count < bestCount || (count === bestCount && turn < bestTurn)) {
        best = job
        bestCount = count
        bestTurn = turn
      }
    }
    return best
  }

  /** Remember that this person's job just started. */
  started(job: Owned): void {
    this.last.set(job.owner, this.turn++)
  }
}