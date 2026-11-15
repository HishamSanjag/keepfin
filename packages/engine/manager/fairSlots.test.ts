import {test} from 'node:test'
import assert from 'node:assert/strict'
import {FairSlots} from './fairSlots.js'
import {Epochs} from './epochs.js'

const job = (id: string, owner?: string) => ({id, owner})

test('with one person the first waiting job goes next, always', () => {
  const waiting = [job('a'), job('b'), job('c')]
  assert.equal(new FairSlots().pick(waiting, [])?.id, 'a')
  assert.equal(new FairSlots().pick(waiting.slice(1), [job('a')])?.id, 'b')
  assert.equal(new FairSlots().pick(waiting, [job('x'), job('y'), job('z')])?.id, 'a')
})

test('the person with the fewest running downloads goes first, so one with 50 queued cannot starve one with 1', () => {
  const waiting = [...Array.from({length: 50}, (_, i) => job(`bob${i}`, 'bob')), job('amy1', 'amy')]
  assert.equal(new FairSlots().pick(waiting, [job('r1', 'bob'), job('r2', 'bob')])?.id, 'amy1')
})

test('ties keep queue order, and within one person their own order (move up included)', () => {
  const waiting = [job('b2', 'bob'), job('a1', 'amy'), job('b1', 'bob')]
  assert.equal(new FairSlots().pick(waiting, [])?.id, 'b2')
  assert.equal(new FairSlots().pick(waiting, [job('r', 'bob')])?.id, 'a1')
  assert.equal(new FairSlots().pick([job('b2', 'bob'), job('b1', 'bob')], [job('r', 'amy')])?.id, 'b2')
})

test('nothing waiting picks nothing', () => assert.equal(new FairSlots().pick([], [job('r')]), undefined))

test('a change to one person fences only that person; a change for everyone fences all', () => {
  const epochs = new Epochs()
  const [first, amy, bob] = [epochs.of(), epochs.of('amy'), epochs.of('bob')]
  epochs.bumpPerson('amy')
  assert.notEqual(epochs.of('amy'), amy)
  assert.equal(epochs.of('bob'), bob)
  assert.equal(epochs.of(), first)
  epochs.bumpPerson(undefined)
  assert.notEqual(epochs.of(), first)
  assert.equal(epochs.of('bob'), bob)
  epochs.bumpAll()
  assert.notEqual(epochs.of('bob'), bob)
})

test('with one slot people take turns: after one has had a go the other is next, however many are queued', () => {
  const slots = new FairSlots()
  const waiting = [job('b1', 'bob'), job('b2', 'bob'), job('b3', 'bob'), job('a1', 'amy')]
  const order: string[] = []
  while (waiting.length) {
    const next = slots.pick(waiting, [])!
    slots.started(next)
    order.push(next.id)
    waiting.splice(waiting.indexOf(next), 1)
  }
  assert.deepEqual(order, ['b1', 'a1', 'b2', 'b3'])
})

test('one person alone always gets the queue order, however long they have been going', () => {
  const slots = new FairSlots()
  const waiting = [job('1'), job('2'), job('3')]
  for (const expected of ['1', '2', '3']) {
    const next = slots.pick(waiting, [])!
    assert.equal(next.id, expected)
    slots.started(next)
    waiting.shift()
  }
})