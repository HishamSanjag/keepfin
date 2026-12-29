import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {Accounts} from './accounts.js'
import {newPassword, resetPassword, runCommand} from './cli.js'
import {Devices} from './devices.js'
import {Sessions} from './sessions.js'

const setup = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-cli-'))
  const accounts = new Accounts({dir})
  const sessions = new Sessions({dir})
  const devices = new Devices({dir})
  const owner = await accounts.createOwner('Hisham', 'old-password-123')
  return {dir, accounts, sessions, devices, owner}
}

test('reset-password sets a working new password and signs the person out, on their apps too', async () => {
  const {accounts, sessions, devices, owner} = await setup()
  const phone = devices.enroll(owner.id, {name: 'Phone', platform: 'android'})
  const token = sessions.create(owner.id, {kind: 'browser', label: 'x', address: '1.2.3.4'})
  const password = await resetPassword({accounts, sessions, devices}, ' hisham ')
  assert.equal(password.length, 16)
  assert.ok(await accounts.verify('Hisham', password))
  assert.equal(await accounts.verify('Hisham', 'old-password-123'), undefined)
  assert.equal(sessions.lookup(token), undefined)
  assert.equal(devices.lookup(phone.token), undefined, 'the app has to sign in again')
})

test('the running server takes in a reset made by the command beside it', async () => {
  const {dir, accounts, sessions, devices, owner} = await setup()
  const token = sessions.create(owner.id, {kind: 'browser', label: 'x', address: '1.2.3.4'})
  const phone = devices.enroll(owner.id, {name: 'Phone', platform: 'android'})
  const cut: string[] = []
  devices.onRevoked((device) => cut.push(device.name))
  // the command is another process: it has stores of its own on the same files
  const password = await resetPassword({accounts: new Accounts({dir}), sessions: new Sessions({dir}), devices: new Devices({dir})}, 'Hisham')
  assert.deepEqual(accounts.reload(), ['Hisham'])
  sessions.reload()
  devices.reload()
  assert.ok(await accounts.verify('Hisham', password))
  assert.equal(sessions.lookup(token), undefined)
  assert.equal(devices.lookup(phone.token), undefined)
  assert.deepEqual(cut, ['Phone'], 'its open connection is closed')
  assert.deepEqual(accounts.reload(), [], 'nothing changed since')
})

test('an unknown person or command is a plain error', async () => {
  const stores = await setup()
  await assert.rejects(resetPassword(stores, 'nobody'), /no person/)
  await assert.rejects(runCommand(['reset-password'], stores), /Usage/)
  await assert.rejects(runCommand(['wat'], stores), /Unknown command/)
  assert.equal(await runCommand([], stores), undefined)
  assert.notEqual(newPassword(), newPassword())
})
