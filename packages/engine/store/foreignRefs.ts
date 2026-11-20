// A library that is one of a union (a server person's) keeps playlist entries for items of the other libraries.

const EVERY = {has: () => true}

export class ForeignRefs {
  on = false

  /** For a projection that is already complete: every member it holds is legitimate. */
  get projected(): {has(id: string): boolean} | undefined {
    return this.on ? EVERY : undefined
  }

  /** Which songs of items this library never held stay: all but those of items deleted (or removed) here. */
  keep(removed: Iterable<string>, views: Iterable<{id: string; status: string}>): ((id: string) => boolean) | undefined {
    if (!this.on) return undefined
    const gone = new Set(removed)
    for (const view of views) if (view.status === 'deleted') gone.add(view.id)
    return (id) => !gone.has(id)
  }
}
