// When an item changes library its favorite, plays and resume point change hands: what the old library's entry said belongs to that
// library's person, so it goes into their state file; what the new owner's state file said goes into the entry (their library now).
import type {LibraryEntry} from './index.js'
import type {PersonStateLike} from './personView.js'

const PERSONAL = ['favorite', 'plays', 'lastPlayedAt', 'position', 'watched'] as const

export interface PersonalCarry {
  /** One entry moves from [from]'s library to [to]'s (person ids): its personal fields are swapped before it is written. */
  move(entry: LibraryEntry, from: string, to: string): void
  /** The state files are written, before the libraries are (a crash then finds the owner's favorite kept twice, never lost). */
  flush(): void
  /** Every library has the moves: what the new owner's state file said about the moved items is dropped. */
  settle(): void
}

export function personalCarry(stateOf: (personId: string) => PersonStateLike): PersonalCarry {
  const touched = new Set<string>()
  let taken: {person: string; id: string}[] = []
  const flushTouched = () => {
    for (const person of touched) stateOf(person).flush?.()
    touched.clear()
  }
  return {
    move(entry, from, to) {
      const mine = entry as Record<string, unknown>
      const had = {favorite: !!entry.favorite, plays: entry.plays, lastPlayedAt: entry.lastPlayedAt, position: entry.position, watched: entry.watched}
      if (PERSONAL.some((key) => !!mine[key] || mine[key] === 0)) {
        stateOf(from).adoptOverlay?.(entry.id, had)
        touched.add(from)
      }
      for (const key of PERSONAL) delete mine[key]
      const theirs = stateOf(to).overlay(entry.id)
      if (theirs.favorite) entry.favorite = true
      if (theirs.plays) entry.plays = theirs.plays
      if (theirs.lastPlayedAt !== undefined) entry.lastPlayedAt = theirs.lastPlayedAt
      if (theirs.position !== undefined) entry.position = theirs.position
      if (theirs.watched) entry.watched = true
      taken.push({person: to, id: entry.id})
    },
    flush: flushTouched,
    settle() {
      for (const {person, id} of taken) {
        stateOf(person).dropOverlay?.(id)
        touched.add(person)
      }
      taken = []
      flushTouched()
    },
  }
}
