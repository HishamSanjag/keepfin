import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {SpaceAccessStore} from './spaceAccess.js'

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kf-access-')), 'space-access.json')
const open = (where: string) => new SpaceAccessStore(where, () => 'olga')

test('a space with no record is the primary person\'s and shared with nobody', () => {
  const store = open(file())
  assert.equal(store.ownerOf('music'), 'olga')
  assert.equal(store.accessOf('music'), undefined)
  assert.equal(store.any, false)
  assert.equal(store.hasForeign, false)
})

test('an owner and the sharing are kept, tidied and survive a restart', () => {
  const where = file()
  const store = open(where)
  store.adopt('bob-music', 'bob')
  store.setAccess('bob-music', {people: {carol: 'add'}, everyone: 'view'})
  store.setAccess('music', {people: {}})
  assert.equal(store.hasForeign, true)
  assert.deepEqual(open(where).accessOf('bob-music'), {everyone: 'view', people: {carol: 'add'}})
  assert.equal(open(where).ownerOf('bob-music'), 'bob')
  assert.equal(open(where).accessOf('music'), undefined)
  assert.deepEqual(open(where).ownedBy('bob'), ['bob-music'])
})

test('adopting a space for the primary person writes nothing', () => {
  const where = file()
  const store = open(where)
  store.adopt('music', 'olga')
  assert.equal(store.any, false)
  assert.equal(fs.existsSync(where), false)
})

test('the first version\'s file keeps its meaning: owners only, everyone and chosen people become View', () => {
  const where = file()
  fs.writeFileSync(where, JSON.stringify({version: 1, spaces: {open: 'everyone', chosen: {people: ['carol', 'bob']}, closed: 'owners', junk: 7}}))
  const store = open(where)
  assert.deepEqual(store.accessOf('open'), {everyone: 'view'})
  assert.deepEqual(store.accessOf('chosen'), {people: {bob: 'view', carol: 'view'}})
  assert.equal(store.accessOf('closed'), undefined)
  assert.equal(store.ownerOf('open'), 'olga')
  assert.equal(store.hasForeign, false)
})

test('moving a person\'s spaces to another person clears the sharing', () => {
  const store = open(file())
  store.adopt('bob-music', 'bob')
  store.setAccess('bob-music', {everyone: 'view'})
  assert.deepEqual(store.transfer('bob', 'olga'), ['bob-music'])
  assert.equal(store.ownerOf('bob-music'), 'olga')
  assert.equal(store.accessOf('bob-music'), undefined)
  assert.equal(store.hasForeign, false)
})

test('releasing a person drops their records and what was shared with them', () => {
  const where = file()
  const store = open(where)
  store.adopt('bob-music', 'bob')
  store.markWelcomed('bob', {music: 'bob-music', other: 'bob-music'})
  store.setAccess('music', {people: {bob: 'manage', carol: 'view'}})
  store.release('bob')
  const again = open(where)
  assert.equal(again.welcomed('bob'), false)
  assert.equal(again.ownerOf('bob-music'), 'olga')
  assert.deepEqual(again.accessOf('music'), {people: {carol: 'view'}})
})

test('where a person\'s downloads go is remembered', () => {
  const where = file()
  const store = open(where)
  assert.equal(store.welcomed('bob'), false)
  store.markWelcomed('bob', {music: 'a', other: 'b'})
  assert.deepEqual(open(where).routesOf('bob'), {music: 'a', other: 'b'})
  assert.equal(open(where).welcomed('bob'), true)
})

test('an owner is "recorded" only when someone owns the space on purpose: handing a space back to the primary person records it, adopting for them does not', () => {
  const store = open(file())
  store.adopt('bob-music', 'bob')
  assert.equal(store.hasOwner('bob-music'), true)
  assert.equal(store.hasOwner('music'), false)
  store.adopt('mine', 'olga')
  assert.equal(store.hasOwner('mine'), false)
  store.transfer('bob', 'olga')
  assert.equal(store.hasOwner('bob-music'), true, 'the library that still holds it is told to give it up')
  assert.equal(store.ownerOf('bob-music'), 'olga')
  assert.equal(store.any, false, 'and nothing is filtered for it')
})
