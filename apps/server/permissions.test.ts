import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {authorize, classOf, OP_CLASSES, OWNER_PREFIXES} from './permissions.js'
import {allPermissions, noPermissions} from './accounts.js'

const owner = {role: 'owner' as const, permissions: allPermissions()}
const person = (p: Partial<ReturnType<typeof noPermissions>> = {}) => ({role: 'person' as const, permissions: {...noPermissions(), ...p}})

/** Every name in the Operation union of the shared contract. */
function contractOps(): string[] {
  const text = readFileSync(new URL('../../packages/shared/contracts.ts', import.meta.url), 'utf8')
  const start = text.indexOf('export type Operation')
  const end = text.indexOf('\nexport type', start + 1)
  return [...text.slice(start, end).matchAll(/^\s*\| '([A-Za-z]+)'/gm)].map((m) => m[1])
}

function libraryOps(): string[] {
  const text = readFileSync(new URL('../../packages/engine/library/ops.ts', import.meta.url), 'utf8')
  const body = text.slice(text.indexOf('libraryOperations'), text.indexOf('])', text.indexOf('libraryOperations')))
  return [...body.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1])
}

test('every operation of the contract and the library is classified', () => {
  const ops = contractOps()
  assert.ok(ops.length > 150, `found ${ops.length} operations`)
  const unclassified = [...new Set([...ops, ...libraryOps()])].filter(
    (op) => !(op in OP_CLASSES) && !OWNER_PREFIXES.some((prefix) => op.startsWith(prefix)),
  )
  assert.deepEqual(unclassified, [])
})

test('the table only names operations that exist', () => {
  const known = new Set([...contractOps(), ...libraryOps()])
  assert.deepEqual(Object.keys(OP_CLASSES).filter((op) => !known.has(op)), [])
})

test('prefixed and unknown operations are owner only', () => {
  for (const op of ['storageCreate', 'setupStart', 'devicesEnable', 'copiesSync', 'combineStart', 'somethingNew', '__proto__', 'toString']) {
    assert.equal(classOf(op), 'owner', op)
    assert.equal(authorize(person({download: true, addFiles: true, delete: true, manageSpaces: true}), op), false, op)
    assert.equal(authorize(owner, op), true, op)
  }
})

test('people get what their permissions allow', () => {
  assert.equal(authorize(person(), 'libraryState'), true)
  assert.equal(authorize(person(), 'playlistSave'), true)
  assert.equal(authorize(person(), 'enqueue'), false)
  assert.equal(authorize(person({download: true}), 'enqueue'), true)
  assert.equal(authorize(person({download: true}), 'libraryDeleteFile'), false)
  assert.equal(authorize(person({delete: true}), 'libraryDeleteFile'), true)
  assert.equal(authorize(person({addFiles: true}), 'libraryImport'), true)
  assert.equal(authorize(person({manageSpaces: true}), 'spaceSave'), true)
  assert.equal(authorize(person({manageSpaces: true}), 'updateSettings'), true)
  assert.equal(authorize(undefined, 'state'), false)
})
