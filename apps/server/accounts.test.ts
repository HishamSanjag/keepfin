import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Accounts, publicPerson} from './accounts.js'

const dir = () => mkdtempSync(path.join(os.tmpdir(), 'keepfin-accounts-'))
const PW = 'correct horse battery'

async function setup() {
  const d = dir()
  const accounts = new Accounts({dir: d})
  const owner = await accounts.createOwner('  Hisham ', PW)
  return {d, accounts, owner}
}

test('setup creates the owner once and stores a scrypt hash', async () => {
  const {d, accounts, owner} = await setup()
  assert.equal(accounts.needsSetup(), false)
  assert.equal(owner.name, 'Hisham')
  assert.match(owner.id, /^[0-9a-f]{32}$/)
  assert.match(owner.passwordHash, /^scrypt\$32768\$8\$1\$/)
  assert.ok(!readFileSync(path.join(d, 'accounts.json'), 'utf8').includes(PW))
  await assert.rejects(accounts.createOwner('Other', PW), /already set up/)
  assert.equal(new Accounts({dir: d}).list().length, 1)
})

test('passwords are checked for length and verified in either case of the name', async () => {
  const {accounts} = await setup()
  await assert.rejects(new Accounts({dir: dir()}).createOwner('A', ''), /Enter a password/)
  assert.equal((await accounts.verify('HISHAM', PW))?.name, 'Hisham')
  assert.equal(await accounts.verify('Hisham', 'wrong password!'), undefined)
  assert.equal(await accounts.verify('nobody', PW), undefined)
})

test('only the owner adds people; names are unique ignoring case', async () => {
  const {accounts, owner} = await setup()
  const sam = await accounts.add(owner.id, {name: 'Sam', password: 'sam-password-1', role: 'person', permissions: {upload: false}})
  assert.deepEqual(sam.permissions, {download: true, upload: false})
  await assert.rejects(accounts.add(owner.id, {name: 'sAm', password: 'sam-password-1'}), /already has that name/)
  await assert.rejects(accounts.add(sam.id, {name: 'Eve', password: 'eve-password-1'}), /Only the owner/)
  await assert.rejects(accounts.add(owner.id, {name: ' ', password: 'eve-password-1'}), /1 to 64/)
})

test('update changes permissions; the last owner cannot be demoted or removed', async () => {
  const {accounts, owner} = await setup()
  const sam = await accounts.add(owner.id, {name: 'Sam', password: 'sam-password-1'})
  assert.equal(accounts.update(owner.id, sam.id, {permissions: {download: false}}).permissions.download, false)
  assert.throws(() => accounts.update(sam.id, sam.id, {role: 'owner'}), /Only the owner/)
  assert.throws(() => accounts.update(owner.id, owner.id, {role: 'person'}), /always be an owner/)
  assert.throws(() => accounts.remove(owner.id, owner.id), /last owner/)
  accounts.remove(owner.id, sam.id)
  assert.equal(accounts.get(sam.id), undefined)
})

test('a person changes their own password; others cannot', async () => {
  const {accounts, owner} = await setup()
  const sam = await accounts.add(owner.id, {name: 'Sam', password: 'sam-password-1'})
  const eve = await accounts.add(owner.id, {name: 'Eve', password: 'eve-password-1'})
  await assert.rejects(accounts.setPassword(sam.id, eve.id, 'new-password-12'), /Only the owner/)
  await accounts.setPassword(sam.id, sam.id, 'new-password-12')
  assert.ok(await accounts.verify('Sam', 'new-password-12'))
  assert.equal(await accounts.verify('Sam', 'sam-password-1'), undefined)
  await accounts.setPassword(owner.id, eve.id, 'eve-newpass-12')
  assert.ok(await accounts.verify('Eve', 'eve-newpass-12'))
})

test('publicPerson and list never carry the hash', async () => {
  const {accounts, owner} = await setup()
  assert.equal('passwordHash' in publicPerson(owner), false)
  assert.equal(JSON.stringify(accounts.list()).includes('scrypt'), false)
})

test('accounts saved with the four old switches keep what they allowed: uploading was "addFiles", the rest is decided by the library', async () => {
  const d = dir()
  const first = new Accounts({dir: d})
  const owner = await first.createOwner('Hisham', PW)
  const sam = await first.add(owner.id, {name: 'Sam', password: 'sam-password-1'})
  const file = path.join(d, 'accounts.json')
  const saved = JSON.parse(readFileSync(file, 'utf8')) as {people: {id: string; permissions: unknown}[]}
  for (const person of saved.people) person.permissions = person.id === sam.id ? {download: false, addFiles: false, delete: true, manageSpaces: true} : {download: true, addFiles: true, delete: true, manageSpaces: true}
  writeFileSync(file, JSON.stringify(saved))
  const reopened = new Accounts({dir: d})
  assert.deepEqual(reopened.get(sam.id)?.permissions, {download: false, upload: false})
  assert.deepEqual(reopened.get(owner.id)?.permissions, {download: true, upload: true})
})

test('a new member starts with both switches on', async () => {
  const {accounts, owner} = await setup()
  assert.deepEqual((await accounts.add(owner.id, {name: 'Eve', password: 'eve-password-1'})).permissions, {download: true, upload: true})
})

test('a storage limit is kept with the account, set and removed by an owner only, and an account saved without one has none', async () => {
  const {d, accounts, owner} = await setup()
  const bob = await accounts.add(owner.id, {name: 'Bob', password: PW})
  assert.equal(accounts.get(bob.id)?.storageLimit, undefined)
  assert.equal(accounts.update(owner.id, bob.id, {storageLimit: 5 * 1024 ** 3}).storageLimit, 5 * 1024 ** 3)
  assert.equal(new Accounts({dir: d}).get(bob.id)?.storageLimit, 5 * 1024 ** 3)
  assert.equal(accounts.update(owner.id, bob.id, {name: 'Robert'}).storageLimit, 5 * 1024 ** 3, 'other edits keep it')
  assert.throws(() => accounts.update(bob.id, bob.id, {storageLimit: 1}), /Only the owner/)
  for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 60, '5' as unknown as number]) assert.throws(() => accounts.update(owner.id, bob.id, {storageLimit: bad}), /size above zero/, String(bad))
  assert.equal(accounts.update(owner.id, bob.id, {storageLimit: null}).storageLimit, undefined)
  assert.equal(new Accounts({dir: d}).get(bob.id)?.storageLimit, undefined)
})

test('a damaged stored limit reads as no limit', async () => {
  const {d, accounts, owner} = await setup()
  const file = path.join(d, 'accounts.json')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  saved.people[0].storageLimit = 'lots'
  writeFileSync(file, JSON.stringify(saved))
  assert.equal(new Accounts({dir: d}).get(owner.id)?.storageLimit, undefined)
  void accounts
})