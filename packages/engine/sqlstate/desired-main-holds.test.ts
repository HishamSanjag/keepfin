import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {makeOp, type SyncJson} from '../../shared/core/sync.js'
import {desiredEntries, type Holds} from './desired.js'
import {SqlState} from './sqlstate.js'

test('desired entries distinguish this replica from another holder, including companions', () => {
  const db = new SqlState(':memory:')
  const actor = randomUUID(), item = randomUUID(), main = randomUUID(), other = randomUUID()
  let seq = 0
  const op = (kind: string, body: Record<string, SyncJson>) => makeOp(actor, ++seq, `${1700000000000 + seq}.000000.${actor}`, kind, body)
  const holds: Holds = {all: true, spaces: [], playlists: [], smart: [], favourites: false}
  const entries = () => [...desiredEntries(db.db, main, holds, true, false, undefined, {nowMs: 0, anyPlacement: true})]
  try {
    db.admit([
      op('item.add', {item, fields: {media: 'audio'}}),
      op('item.revise', {item, content: 'sha256:' + 'a'.repeat(64), size: 100, parents: []}),
      op('item.place', {item, place: other, path: 'song.mp3'}),
      op('item.set', {item, field: 'companion:.lrc', value: {content: 'sha256:' + 'b'.repeat(64), size: 10}}),
    ])
    assert.equal(entries().length, 2)
    assert.ok(entries().every(e => e.mainHolds === false))
    db.admit([op('item.place', {item, place: main, path: 'song.mp3'})])
    assert.ok(entries().every(e => e.mainHolds !== false))
    db.admit([op('item.place', {item, place: main, path: null})])
    assert.ok(entries().every(e => e.mainHolds === false))
  } finally { db.close() }
})
