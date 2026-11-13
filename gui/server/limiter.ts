import {HttpError} from './routes/context.js'

/** Runs at most [max] jobs at once and queues the rest; refuses when more than [maxWaiting] are queued. */
export class Limiter {
  private running = 0
  private readonly waiting: (() => void)[] = []

  constructor(
    private readonly max = 4,
    private readonly maxWaiting = 32,
  ) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.max) {
      if (this.waiting.length >= this.maxWaiting) throw new HttpError(503, 'The server is busy. Try again in a moment.')
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    } else this.running++
    try {
      return await work()
    } finally {
      const next = this.waiting.shift()
      if (next) next() // the slot passes to the next job
      else this.running--
    }
  }
}
