import assert from 'node:assert/strict'
import {test} from 'node:test'
import {atLeast, describeAccess, isDefaultAccess, migrateAccess, parseAccess, sameAccess, standingOf, tidyAccess, type SpaceAccess} from './visibility.js'

const bob = {personId: 'bob'}
const carol = {personId: 'carol'}

test('the owner of a space is its owner, whatever the access says', () => {
  assert.equal(standingOf(bob, 'bob', undefined), 'own')
  assert.equal(standingOf(bob, 'bob', {everyone: 'view'}), 'own')
})

test('a space nobody shared is hidden from everyone else', () => {
  assert.equal(standingOf(carol, 'bob', undefined), undefined)
  assert.equal(standingOf(carol, 'bob', {}), undefined)
  assert.equal(standingOf(carol, 'bob', {people: {dan: 'manage'}}), undefined)
})

test('everyone and chosen people get their level, the higher one wins', () => {
  assert.equal(standingOf(carol, 'bob', {everyone: 'view'}), 'view')
  assert.equal(standingOf(carol, 'bob', {people: {carol: 'add'}}), 'add')
  assert.equal(standingOf(carol, 'bob', {everyone: 'manage', people: {carol: 'view'}}), 'manage')
  assert.equal(standingOf(carol, 'bob', {everyone: 'view', people: {carol: 'add'}}), 'add')
})

test('levels include the ones before them; owning includes all', () => {
  assert.equal(atLeast(undefined, 'view'), false)
  assert.equal(atLeast('view', 'view'), true)
  assert.equal(atLeast('view', 'add'), false)
  assert.equal(atLeast('add', 'view'), true)
  assert.equal(atLeast('add', 'manage'), false)
  assert.equal(atLeast('manage', 'add'), true)
  assert.equal(atLeast('manage', 'own'), false)
  assert.equal(atLeast('own', 'manage'), true)
})

test('parseAccess reads levels, tidies and checks people', () => {
  assert.deepEqual(parseAccess({everyone: 'view', people: {z: 'add', a: 'manage'}}), {everyone: 'view', people: {a: 'manage', z: 'add'}})
  assert.deepEqual(parseAccess({}), {})
  assert.deepEqual(parseAccess({everyone: null, people: {}}), {})
  assert.throws(() => parseAccess({people: {ghost: 'view'}}, (id) => id === 'bob'), /Choose who can see/)
  assert.deepEqual(parseAccess({people: {bob: 'view'}}, (id) => id === 'bob'), {people: {bob: 'view'}})
})

test('parseAccess refuses anything else', () => {
  for (const bad of [undefined, null, 5, 'everyone', 'owners', [], {everyone: 'edit'}, {people: ['bob']}, {people: {bob: 'edit'}}, {people: {'': 'view'}}, {people: {['x'.repeat(201)]: 'view'}}, {people: Object.fromEntries(Array.from({length: 501}, (_, n) => [`p${n}`, 'view']))}])
    assert.throws(() => parseAccess(bad), /Choose who can see/)
})

test('earlier access values keep their meaning at view level', () => {
  assert.equal(migrateAccess('owners'), undefined)
  assert.deepEqual(migrateAccess('everyone'), {everyone: 'view'})
  assert.deepEqual(migrateAccess({people: ['b', 'a']}), {people: {a: 'view', b: 'view'}})
  assert.equal(migrateAccess({people: []}), undefined)
  assert.deepEqual(migrateAccess({everyone: 'add'}), {everyone: 'add'})
  assert.equal(migrateAccess(7), undefined)
})

test('default access, tidying and comparing', () => {
  const none: (SpaceAccess | undefined)[] = [undefined, {}, {people: {}}]
  for (const access of none) assert.equal(isDefaultAccess(access), true)
  assert.equal(isDefaultAccess({everyone: 'view'}), false)
  assert.equal(tidyAccess({people: {}}), undefined)
  assert.equal(sameAccess(undefined, {}), true)
  assert.equal(sameAccess({people: {a: 'view', b: 'add'}}, {people: {b: 'add', a: 'view'}}), true)
  assert.equal(sameAccess({everyone: 'view'}, {everyone: 'add'}), false)
})

test('describeAccess names people and levels', () => {
  assert.equal(describeAccess(undefined), 'nobody else')
  assert.equal(describeAccess({everyone: 'add'}), 'everyone (add)')
  assert.equal(describeAccess({everyone: 'view', people: {a: 'manage'}}, (id) => id.toUpperCase()), 'everyone (view), A (manage)')
})
