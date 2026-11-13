import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {isPersonId, People} from './registry.js'

const root = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-people-'))

test('stores are cached per person and persist', () => {
  const dir = root()
  const people = new People({dir})
  const a = people.forPerson('alice')
  assert.equal(people.forPerson('alice'), a)
  a.state.setFavorite('x', true)
  a.prefs.apply({startPage: 'library'})
  people.closeAll()
  const again = new People({dir}).forPerson('alice')
  assert.equal(again.state.favorite('x'), true)
  assert.equal(again.prefs.get().settings.startPage, 'library')
})

test('the least recently used person is closed past the limit', () => {
  const dir = root()
  const people = new People({dir, limit: 2})
  const a = people.forPerson('a')
  a.state.setFavorite('x', true)
  people.forPerson('b')
  people.forPerson('a')
  people.forPerson('c')
  assert.equal(existsSync(path.join(dir, 'b', 'state.json')), false)
  assert.notEqual(people.forPerson('b'), a)
  assert.equal(people.forPerson('a').state.favorite('x'), true)
  people.closeAll()
})

test('remove deletes the person folder', () => {
  const dir = root()
  const people = new People({dir})
  people.forPerson('gone').state.setFavorite('x', true)
  people.remove('gone')
  assert.equal(existsSync(path.join(dir, 'gone')), false)
  assert.equal(people.forPerson('gone').state.favorite('x'), false)
  people.closeAll()
})

test('bad person ids are refused', () => {
  const people = new People({dir: root()})
  for (const bad of ['', '..', '../x', 'a/b', 'a\\b', 'x'.repeat(65), 'a.b']) {
    assert.equal(isPersonId(bad), false)
    assert.throws(() => people.forPerson(bad))
    assert.throws(() => people.remove(bad))
  }
  assert.equal(isPersonId('a1_-B'), true)
})
