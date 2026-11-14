import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Collection} from '../../shared/library.js'
import {guardRequest} from './guard.js'
import {mayOpenMedia} from './mediaGuard.js'
import {visibilityFor} from './visibility.js'

const items: Record<string, {space: string; addedBy?: string}> = {mine: {space: 'closed', addedBy: 'bob'}, theirs: {space: 'closed'}, open: {space: 'open'}}
const see = visibilityFor({personId: 'bob', role: 'person'}, {accessOf: (space) => (space === 'open' ? 'everyone' : undefined), lookup: (id) => items[id], holding: () => new Set(['closed'])})
const album = (id: string, itemIds: string[], kind: Collection['kind'] = 'album'): Collection => ({id, name: id, kind, space: 'closed', itemIds, seen: [], createdAt: 1, updatedAt: 1})
const collections: Record<string, Collection> = {mixed: album('mixed', ['mine', 'theirs']), hiddenOnly: album('hiddenOnly', ['theirs']), list: album('list', ['mine'], 'own')}
const deps = {visibility: see, collection: (id: string) => collections[id], spaceExists: (id: string) => ['closed', 'open', 'secret'].includes(id)}

test('an owner is never restricted', () => {
  const owner = visibilityFor({personId: 'o', role: 'owner'}, {accessOf: () => undefined, lookup: () => undefined, holding: () => new Set()})
  assert.equal(owner.restricted, false)
  assert.equal(owner.seesId('anything'), true)
})

test('ids: own and shared are seen, hidden and unknown are not', () => {
  assert.deepEqual(['mine', 'open', 'theirs', 'nope', 7].map((id) => see.seesId(id)), [true, true, false, false, false])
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

test('single ids, collections and spaces are guarded; other ops are untouched', () => {
  assert.notEqual(guardRequest({op: 'libraryDetails', id: 'theirs'} as never, deps).request.id, 'theirs')
  assert.equal(guardRequest({op: 'libraryDetails', id: 'mine'} as never, deps).request.id, 'mine')
  assert.notEqual(guardRequest({op: 'collectionFollow', id: 'hiddenOnly'} as never, deps).request.id, 'hiddenOnly')
  assert.notEqual(guardRequest({op: 'collectionCheck', id: 'list'} as never, deps).request.id, 'list')
  assert.equal(guardRequest({op: 'collectionFollow', id: 'mixed'} as never, deps).request.id, 'mixed')
  assert.notEqual(guardRequest({op: 'libraryMove', ids: [], space: 'secret'} as never, deps).request.space, 'secret')
  assert.equal(guardRequest({op: 'libraryMove', ids: [], space: 'open'} as never, deps).request.space, 'open')
  assert.notEqual(guardRequest({op: 'spaceDelete', id: 'secret'} as never, deps).request.id, 'secret')
  assert.equal(guardRequest({op: 'collectionAdd', id: 'someplaylist', ids: ['mine']} as never, deps).request.id, 'someplaylist')
  assert.equal(guardRequest({op: 'state'} as never, deps).request.op, 'state')
})

test('adding from a collection brings only the items the person can see', () => {
  const {request} = guardRequest({op: 'libraryAddFrom', ids: [], collectionIds: ['mixed', 'hiddenOnly', 'list'], space: 'open', addMode: 'copy'} as never, deps)
  assert.deepEqual(request.ids, ['mine'])
  assert.deepEqual(request.collectionIds, [])
})

test('media: hidden items, other people\'s downloads and paired devices are refused', () => {
  const guard = {visibility: see, caller: {personId: 'bob', role: 'person' as const}, primaryPersonId: 'olga', job: (id: string) => (id === 'j1' ? {owner: 'bob'} : id === 'j2' ? {} : undefined)}
  const may = (url: string) => mayOpenMedia(url, guard)
  assert.deepEqual(['item/mine', 'art/mine', 'prepared/mine', 'video/mine', 'sub/mine/0', 'item/open'].map((one) => may(`keepfin-media://${one}`)), [true, true, true, true, true, true])
  assert.deepEqual(['item/theirs', 'art/theirs', 'prepared/theirs', 'video/theirs', 'sub/theirs/0', 'item/nope'].map((one) => may(`keepfin-media://${one}`)), [false, false, false, false, false, false])
  assert.equal(may('keepfin-media://hls/mine/original/index.m3u8'), true)
  assert.equal(may('keepfin-media://hls/theirs/original/index.m3u8'), false)
  assert.equal(may('keepfin-media://job/j1'), true)
  assert.equal(may('keepfin-media://job/j2'), false)
  assert.equal(may('keepfin-media://peer/abc'), false)
})
