import assert from 'node:assert/strict'
import {test} from 'node:test'
import {admits, describeAccess, itemVisible, parseAccess, sameAccess, spaceListed, type SpaceAccess, type Viewer} from './visibility.js'

const owner: Viewer = {personId: 'olga', role: 'owner'}
const bob: Viewer = {personId: 'bob', role: 'person'}
const carol: Viewer = {personId: 'carol', role: 'person'}
const access: Record<string, SpaceAccess> = {open: 'everyone', chosen: {people: ['carol']}, closed: 'owners'}
const of = (space: string) => access[space]

test('an owner sees every item', () => {
  for (const space of ['open', 'chosen', 'closed', 'unknown']) assert.equal(itemVisible(owner, {space}, of), true)
})

test('a person sees what they added, wherever it is', () => {
  assert.equal(itemVisible(bob, {space: 'closed', addedBy: 'bob'}, of), true)
  assert.equal(itemVisible(bob, {space: 'chosen', addedBy: 'bob'}, of), true)
  assert.equal(itemVisible(bob, {space: 'closed', addedBy: 'carol'}, of), false)
})

test('a person sees a space shared with everyone or with them by name', () => {
  assert.equal(itemVisible(bob, {space: 'open'}, of), true)
  assert.equal(itemVisible(bob, {space: 'chosen'}, of), false)
  assert.equal(itemVisible(carol, {space: 'chosen'}, of), true)
})

test('spaces are private until shared: no access, owners and unknown spaces hide', () => {
  assert.equal(itemVisible(bob, {space: 'closed'}, of), false)
  assert.equal(itemVisible(bob, {space: 'unknown'}, of), false)
  assert.equal(itemVisible(bob, {space: 'unknown', addedBy: undefined}, () => undefined), false)
})

test('an item the scanner found (no adder) belongs to nobody in particular', () => {
  assert.equal(itemVisible(bob, {space: 'closed', addedBy: undefined}, of), false)
})

test('a space is listed when it admits the person or holds something they added', () => {
  const holds = (space: string) => space === 'closed'
  assert.equal(spaceListed(bob, 'open', of, () => false), true)
  assert.equal(spaceListed(bob, 'chosen', of, () => false), false)
  assert.equal(spaceListed(bob, 'closed', of, holds), true)
  assert.equal(spaceListed(bob, 'chosen', of, holds), false)
  assert.equal(spaceListed(owner, 'closed', of, () => false), true)
})

test('admits: owners always, everyone, chosen', () => {
  assert.equal(admits(undefined, owner), true)
  assert.equal(admits(undefined, bob), false)
  assert.equal(admits('everyone', bob), true)
  assert.equal(admits({people: ['bob']}, bob), true)
  assert.equal(admits({people: ['bob']}, carol), false)
})

test('parseAccess accepts the three shapes and sorts people', () => {
  assert.equal(parseAccess('owners'), 'owners')
  assert.equal(parseAccess('everyone'), 'everyone')
  assert.deepEqual(parseAccess({people: ['z', 'a', 'a']}), {people: ['a', 'z']})
})

test('parseAccess refuses anything else', () => {
  for (const bad of [undefined, null, 5, 'nobody', [], {people: 'bob'}, {people: [1]}, {people: ['']}, {people: ['x'.repeat(201)]}, {people: Array.from({length: 501}, (_, n) => `p${n}`)}])
    assert.throws(() => parseAccess(bad), /Choose who can see/)
})

test('sameAccess and describeAccess', () => {
  assert.equal(sameAccess(undefined, 'owners'), true)
  assert.equal(sameAccess('everyone', 'owners'), false)
  assert.equal(sameAccess({people: ['a']}, {people: ['a']}), true)
  assert.equal(describeAccess(undefined), 'owners only')
  assert.equal(describeAccess('everyone'), 'everyone')
  assert.equal(describeAccess({people: ['a', 'b']}), '2 chosen people')
  assert.equal(describeAccess({people: ['a']}), '1 chosen person')
})
