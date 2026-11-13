import {test} from 'node:test'
import assert from 'node:assert/strict'
import {jobsFor, mayActOn, ownerOf, stampFor} from './jobsFor.js'

const jobs = [{id: 'a'}, {id: 'b', owner: 'mia'}, {id: 'c', owner: 'sam'}]

test('owners see every job; a person sees only their own', () => {
  assert.equal(jobsFor(jobs, {personId: 'local', role: 'owner'}, 'local').length, 3)
  assert.deepEqual(jobsFor(jobs, {personId: 'mia', role: 'person'}, 'local').map((j) => j.id), ['b'])
  // an unstamped job belongs to the primary person
  assert.deepEqual(jobsFor(jobs, {personId: 'local', role: 'person'}, 'local').map((j) => j.id), ['a'])
  assert.equal(ownerOf(jobs[0], 'local'), 'local')
  assert.equal(mayActOn(jobs[2], {personId: 'mia', role: 'person'}, 'local'), false)
})

test('the primary person gets no stamp', () => {
  assert.equal(stampFor('local', 'local'), undefined)
  assert.equal(stampFor('mia', 'local'), 'mia')
})
