import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import type {Collection} from '../../shared/library.js'
import type {SpaceAccess} from '../../shared/visibility.js'
import {guardRequest, NOT_ALLOWED} from './guard.js'
import {mayOpenMedia} from './mediaGuard.js'
import {OP_RULES} from './opRules.js'
import {visibilityFor} from './visibility.js'

// bob owns "bobs"; olga owns "private" and shares "viewable" (view), "addable" (add) and "managed" (manage) with bob
const owners: Record<string, string> = {bobs: 'bob', private: 'olga', viewable: 'olga', addable: 'olga', managed: 'olga'}
const shares: Record<string, SpaceAccess> = {viewable: {people: {bob: 'view'}}, addable: {everyone: 'add'}, managed: {people: {bob: 'manage'}}}
const items: Record<string, {space: string}> = {mine: {space: 'bobs'}, theirs: {space: 'private'}, look: {space: 'viewable'}, adds: {space: 'addable'}, runs: {space: 'managed'}}
const see = visibilityFor({personId: 'bob'}, {ownerOf: (space) => owners[space] ?? 'olga', accessOf: (space) => shares[space], lookup: (id) => items[id]})
const album = (id: string, itemIds: string[], space: string, kind: Collection['kind'] = 'album'): Collection => ({id, name: id, kind, space, itemIds, seen: [], createdAt: 1, updatedAt: 1})
const collections: Record<string, Collection> = {
  mixed: album('mixed', ['mine', 'theirs'], 'bobs'),
  hiddenOnly: album('hiddenOnly', ['theirs'], 'private'),
  list: album('list', ['mine'], 'bobs', 'own'),
  looked: album('looked', ['look'], 'viewable'),
}
const deps = {visibility: see, collection: (id: string) => collections[id]}
const guard = (request: Record<string, unknown>) => guardRequest(request as never, deps).request as Record<string, unknown>

test('a person who is nobody to a space is restricted; ids reach the space they are in', () => {
  assert.equal(see.restricted, true)
  assert.deepEqual(['mine', 'look', 'adds', 'runs', 'theirs', 'nope', 7].map((id) => see.seesId(id)), [true, true, true, true, false, false, false])
  assert.deepEqual(['bobs', 'viewable', 'addable', 'managed', 'private', 'nope', 'favorites'].map((id) => see.standing(id)), ['own', 'view', 'add', 'manage', undefined, undefined, 'view'])
})

test('a collection keeps only visible items and goes when none is left', () => {
  assert.deepEqual(see.collection(collections.mixed)?.itemIds, ['mine'])
  assert.equal(see.collection(collections.hiddenOnly), undefined)
})

test('hidden item ids in a request become ids that exist nowhere, and come back in the answer', () => {
  const {request, restore} = guardRequest({op: 'libraryFavorite', ids: ['mine', 'theirs'], favorite: true} as never, deps)
  assert.equal((request.ids as string[])[0], 'mine')
  assert.notEqual((request.ids as string[])[1], 'theirs')
  assert.equal(see.seesId((request.ids as string[])[1]), false)
  assert.deepEqual(restore({failed: [{id: (request.ids as string[])[1], message: 'x'}]}), {failed: [{id: 'theirs', message: 'x'}]})
})

test('a hidden id answers like an unknown one: both are swapped, neither is refused in words', () => {
  for (const op of ['libraryRename', 'libraryDeleteFile', 'libraryEditInfo', 'libraryDetails']) {
    assert.notEqual(guard({op, id: 'theirs'}).id, 'theirs', op)
    assert.notEqual(guard({op, id: 'nope'}).id, 'nope', op)
  }
  assert.notEqual(guard({op: 'spaceDelete', id: 'private'}).id, 'private')
  assert.notEqual(guard({op: 'spaceDelete', id: 'nope'}).id, 'nope')
})

test('each level allows exactly its operations on the items of a shared space', () => {
  const ok = (op: string, id: string, extra: Record<string, unknown> = {}) => {
    const request = {op, ...extra, ...(Array.isArray(extra.ids) || op === 'libraryMove' || op === 'libraryTag' || op === 'libraryAddFrom' ? {ids: [id]} : {id})}
    try {
      return guard(request) && true
    } catch (error) {
      assert.equal((error as Error).message, NOT_ALLOWED)
      return false
    }
  }
  const view = ['libraryDetails', 'libraryPlayback', 'libraryLyrics', 'libraryPrepare', 'libraryFavorite']
  const add = ['libraryGetMusicVideo']
  const manage = ['libraryRename', 'libraryEditInfo', 'libraryFindLyrics', 'libraryRemoveMusicVideo', 'libraryDeleteFile']
  for (const op of view) for (const id of ['look', 'adds', 'runs']) assert.equal(ok(op, id), true, `${op} ${id}`)
  for (const op of add) assert.deepEqual(['look', 'adds', 'runs'].map((id) => ok(op, id)), [false, true, true], op)
  for (const op of manage) assert.deepEqual(['look', 'adds', 'runs', 'mine'].map((id) => ok(op, id)), [false, false, true, true], op)
  assert.deepEqual(['look', 'adds', 'runs'].map((id) => ok('libraryTag', id, {tags: {add: ['x']}})), [false, false, true])
  assert.deepEqual(['look', 'adds', 'runs'].map((id) => ok('libraryMove', id, {space: 'bobs'})), [false, false, true])
  // copying with "Add from" leaves the original where it is, so looking is enough; a move never is
  assert.equal(ok('libraryAddFrom', 'look', {space: 'bobs', addMode: 'copy'}), true)
  assert.equal(ok('libraryAddFrom', 'look', {space: 'bobs'}), false)
  assert.equal(ok('libraryMove', 'look', {space: 'bobs', copy: true}), false)
})

test('putting things into a space takes Add there', () => {
  const into = (op: string, space: string) => {
    try {
      return guard({op, space, ids: [], urls: []}).space === space
    } catch (error) {
      assert.equal((error as Error).message, NOT_ALLOWED)
      return false
    }
  }
  for (const op of ['libraryImport', 'libraryMove', 'libraryAddFrom', 'enqueue', 'enqueueDiscovered', 'libraryMatch']) {
    assert.deepEqual(['bobs', 'viewable', 'addable', 'managed'].map((space) => into(op, space)), [true, false, true, true], op)
    assert.notEqual(guard({op, space: 'private'}).space, 'private', op)
    assert.notEqual(guard({op, space: 'nope'}).space, 'nope', op)
  }
})

test('only a space\'s owner changes the space or its sharing', () => {
  assert.equal(guard({op: 'spaceDelete', id: 'bobs'}).id, 'bobs')
  assert.throws(() => guard({op: 'spaceDelete', id: 'managed'}), new RegExp(NOT_ALLOWED))
  assert.throws(() => guard({op: 'spaceDelete', id: 'viewable'}), new RegExp(NOT_ALLOWED))
})

test('downloaded collections: following needs Manage, checking Add, looking View', () => {
  assert.equal(guard({op: 'collectionOpened', id: 'looked'}).id, 'looked')
  assert.throws(() => guard({op: 'collectionCheck', id: 'looked'}), new RegExp(NOT_ALLOWED))
  assert.throws(() => guard({op: 'collectionFollow', id: 'looked'}), new RegExp(NOT_ALLOWED))
  assert.equal(guard({op: 'collectionFollow', id: 'mixed'}).id, 'mixed')
  assert.notEqual(guard({op: 'collectionFollow', id: 'hiddenOnly'}).id, 'hiddenOnly')
  assert.notEqual(guard({op: 'collectionCheck', id: 'list'}).id, 'list')
  assert.equal(guard({op: 'collectionAdd', id: 'someplaylist', ids: ['mine']}).id, 'someplaylist')
  assert.equal(guard({op: 'state'}).op, 'state')
})

test('adding from a collection brings only the items the person can see', () => {
  const request = guard({op: 'libraryAddFrom', ids: [], collectionIds: ['mixed', 'hiddenOnly', 'list'], space: 'bobs', addMode: 'copy'})
  assert.deepEqual(request.ids, ['mine'])
  assert.deepEqual(request.collectionIds, [])
})

test('media: hidden items, other people\'s downloads and paired devices are refused', () => {
  const media = {visibility: see, caller: {personId: 'bob', role: 'person' as const}, primaryPersonId: 'olga', job: (id: string) => (id === 'j1' ? {owner: 'bob'} : id === 'j2' ? {} : id === 'j3' ? {owner: 'olga'} : undefined)}
  const may = (url: string) => mayOpenMedia(url, media)
  assert.deepEqual(['item/mine', 'art/mine', 'prepared/mine', 'video/mine', 'sub/mine/0', 'item/look'].map((one) => may(`keepfin-media://${one}`)), [true, true, true, true, true, true])
  assert.deepEqual(['item/theirs', 'art/theirs', 'prepared/theirs', 'video/theirs', 'sub/theirs/0', 'item/nope'].map((one) => may(`keepfin-media://${one}`)), [false, false, false, false, false, false])
  assert.equal(may('keepfin-media://hls/mine/original/index.m3u8'), true)
  assert.equal(may('keepfin-media://hls/theirs/original/index.m3u8'), false)
  assert.equal(may('keepfin-media://job/j1'), true)
  assert.equal(may('keepfin-media://job/j2'), false)
  assert.equal(may('keepfin-media://peer/abc'), false)
  // an owner of the server reaches a download only if it is theirs
  const owner = {...media, caller: {personId: 'otto', role: 'owner' as const}, visibility: visibilityFor({personId: 'otto'}, {ownerOf: () => 'olga', accessOf: () => undefined, lookup: () => undefined})}
  assert.equal(mayOpenMedia('keepfin-media://job/j1', owner), false)
  assert.equal(mayOpenMedia('keepfin-media://job/j3', {...owner, caller: {personId: 'olga', role: 'owner'}}), true)
})

/** Every name in the Operation union of the shared contract. */
function contractOps(): string[] {
  const text = readFileSync(new URL('../../shared/contracts.ts', import.meta.url), 'utf8')
  const start = text.indexOf('export type Operation')
  const end = text.indexOf('\nexport type', start + 1)
  return [...text.slice(start, end).matchAll(/^\s*\| '([A-Za-z]+)'/gm)].map((m) => m[1])
}

function libraryOps(): string[] {
  const text = readFileSync(new URL('./ops.ts', import.meta.url), 'utf8')
  const body = text.slice(text.indexOf('libraryOperations'), text.indexOf('])', text.indexOf('libraryOperations')))
  return [...body.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1])
}

test('every operation is classified in the guard\'s table, so a new one cannot skip the check', () => {
  const ops = contractOps()
  assert.ok(ops.length > 150, `found ${ops.length} operations`)
  const missing = [...new Set([...ops, ...libraryOps()])].filter((op) => !(op in OP_RULES))
  assert.deepEqual(missing, [], 'add each new operation to packages/engine/library/opRules.ts: what its id, ids and space name, and the standing needed')
})

test('the table only names operations that exist', () => {
  const known = new Set([...contractOps(), ...libraryOps()])
  assert.deepEqual(Object.keys(OP_RULES).filter((op) => !known.has(op)), [])
})

test('every operation the library runs on an item id has a rule for it', () => {
  const text = readFileSync(new URL('./ops.ts', import.meta.url), 'utf8')
  const namesItems = [...text.matchAll(/case '([A-Za-z]+)':[^]*?(?=\n    case '|\n    default:)/g)].filter((one) => /request\.ids?\b/.test(one[0]) && !/request\.ids\b.*collection/i.test(one[1])).map((one) => one[1])
  const silent = namesItems.filter((op) => !OP_RULES[op]?.id && !OP_RULES[op]?.ids && !OP_RULES[op]?.elsewhere && !['libraryUndo'].includes(op))
  // collectionSave and its kin read their own playlists (a person's own state), not library items
  const ownLists = new Set(['collectionSave', 'playlistSave', 'collectionDelete', 'playlistDelete', 'collectionExport', 'playlistExport', 'collectionAdd', 'collectionRemove', 'collectionReorder', 'libraryEraseTrashed', 'followingCheck', 'unfollowArtist', 'keepRelease'])
  assert.deepEqual(silent.filter((op) => !ownLists.has(op)), [])
})
