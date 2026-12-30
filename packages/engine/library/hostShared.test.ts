// The lists of shared spaces while the library changes under them.
import assert from 'node:assert/strict'
import {mock, test} from 'node:test'
import type {Space} from '../../shared/library.js'
import {hostShared, type SharedContent} from './hostShared.js'
import type {LibraryEntry} from './index.js'

test('a file that arrives while a page is being read does not fail the page', async () => {
  mock.timers.enable({apis: ['Date'], now: 1_000_000})
  try {
    const entry = (id: string) => ({id, space: 'music', title: id, kind: 'audio', addedAt: 1, hasArt: false}) as unknown as LibraryEntry
    const recorded = new Map<string, SharedContent>([['a', {content: 'sha256:a', size: 1}]])
    let reads = 0
    const shared = hostShared({
      visibility: () => ({standing: () => 'view'}) as never,
      spaces: () => [{id: 'music', name: 'Music', kind: 'music', type: 'folder', folder: '/m'} as unknown as Space],
      ownerOf: () => 'owner',
      nameOf: () => 'Alex',
      itemsOf: () => [entry('a'), entry('b')],
      lookup: entry,
      artPath: async () => undefined,
      favoriteIds: () => [],
      findFile: async () => null,
      contents: async () => {
        const now = new Map(recorded)
        // what was just read is already old when it is used, and the new file has come in
        if (reads++ === 0) {
          recorded.set('b', {content: 'sha256:b', size: 2})
          mock.timers.tick(5000)
        }
        return now
      },
    })
    const page = await shared.items({personId: 'bob', role: 'person'}, 'music', undefined, 10)
    assert.deepEqual(page?.items.map((item) => item.id), ['a'])
    mock.timers.tick(5000)
    assert.equal((await shared.spaces({personId: 'bob', role: 'person'})).spaces[0]?.count, 2)
  } finally {
    mock.timers.reset()
  }
})
