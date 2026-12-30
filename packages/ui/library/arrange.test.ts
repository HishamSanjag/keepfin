import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {LibraryItem} from '../../shared/library.js'
import {arrangeItems, jumpsOf, monthsOf, nameJumps} from './arrange.js'

const item = (title: string, addedAt = 0, more: Partial<LibraryItem> = {}) => ({id: title, title, addedAt, size: 1, kind: 'audio', ...more}) as LibraryItem
const on = (year: number, month: number, day = 3) => new Date(year, month - 1, day).getTime()

test('arrange: a list’s own order stays, and reverse turns any order round', () => {
  const items = [item('B'), item('A'), item('C')]
  assert.deepEqual(arrangeItems(items, {sort: 'order', reverse: false}).map((i) => i.title), ['B', 'A', 'C'])
  assert.deepEqual(arrangeItems(items, {sort: 'title', reverse: true}).map((i) => i.title), ['C', 'B', 'A'])
  assert.deepEqual(items.map((i) => i.title), ['B', 'A', 'C'])
})

test('arrange: months over a list by date cover every item', () => {
  const months = monthsOf([item('a', on(2026, 12)), item('b', on(2026, 12, 1)), item('c', on(2026, 11)), item('d', on(2025, 12))])
  assert.deepEqual(months.map((month) => month.count), [2, 1, 1])
})

test('arrange: long lists get letters or dates to jump to, short ones none', () => {
  const names = Array.from({length: 80}, (_, index) => `${String.fromCharCode(65 + Math.floor(index / 8))} song ${index}`)
  assert.equal(nameJumps(names.slice(0, 20)), undefined)
  assert.deepEqual(nameJumps(['1 first', ...names])?.slice(0, 3).map((jump) => [jump.label, jump.index]), [['#', 0], ['A', 1], ['B', 9]])
  const dated = Array.from({length: 80}, (_, index) => item(`v${index}`, on(2026 - Math.floor(index / 2), 5)))
  const jumps = jumpsOf(dated, 'added')!
  assert.ok(jumps.length <= 30 && jumps[0].label === '2026')
  assert.equal(jumpsOf(dated, 'plays'), undefined)
})

test('arrange: two albums with one name stay two albums', () => {
  const track = (artist: string, number: number) => item(`${artist} ${number}`, 0, {album: 'Greatest Hits', albumArtist: artist, track: number})
  const mixed = [track('Mira', 2), track('Ivo', 1), track('Mira', 1), track('Ivo', 2)]
  assert.deepEqual(arrangeItems(mixed, {sort: 'album', reverse: false}).map((i) => i.title), ['Ivo 1', 'Ivo 2', 'Mira 1', 'Mira 2'])
})
