import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import {Accounts} from './accounts.js'
import {newPassword, resetPassword, runCommand} from './cli.js'
import {Sessions} from './sessions.js'

const setup = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-cli-'))
  const accounts = new Accounts({dir})
  const sessions = new Sessions({dir})
  const owner = await accounts.createOwner('Hisham', 'old-password-123')
  return {accounts, sessions, owner}
}

test('reset-password sets a working new password and signs the person out', async () => {
  const {accounts, sessions, owner} = await setup()
  const token = sessions.create(owner.id, {kind: 'browser', label: 'x', address: '1.2.3.4'})
  const password = await resetPassword(accounts, sessions, ' hisham ')
  assert.equal(password.length, 16)
  assert.ok(await accounts.verify('Hisham', password))
  assert.equal(await accounts.verify('Hisham', 'old-password-123'), undefined)
  assert.equal(sessions.lookup(token), undefined)
})

test('an unknown person or command is a plain error', async () => {
  const {accounts, sessions} = await setup()
  await assert.rejects(resetPassword(accounts, sessions, 'nobody'), /no person/)
  await assert.rejects(runCommand(['reset-password'], accounts, sessions), /Usage/)
  await assert.rejects(runCommand(['wat'], accounts, sessions), /Unknown command/)
  assert.equal(await runCommand([], accounts, sessions), undefined)
  assert.notEqual(newPassword(), newPassword())
})
