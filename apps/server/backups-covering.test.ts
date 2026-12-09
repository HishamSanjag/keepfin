// A person's devices learn which of the server's backups hold their library (for Where), without the server's folders.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {test} from 'node:test'
import type {SecretBox} from '../../packages/engine/cloud/accounts.js'
import {ServerAccount} from '../../packages/engine/server/serverAccount.js'
import {fetchBackups} from '../../packages/engine/server/serverBackups.js'
import {startStack} from './stackKit.js'

const box: SecretBox = {available: () => true, encrypt: (plain) => Buffer.from(plain, 'utf8').reverse(), decrypt: (blob) => Buffer.from(blob).reverse().toString('utf8')}

test("a device gets the backups of its person's library and Everyone's, never another person's or a folder", async () => {
  const stack = await startStack()
  const account = new ServerAccount({dir: path.join(stack.root, 'app'), box})
  try {
    const call = (route: string, method: string, cookie: string, body?: unknown) => fetch(stack.url + route, {method, headers: {Origin: stack.url, Cookie: cookie, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)})
    const owner = (await call('/api/v1/signin', 'POST', '', stack.owner)).headers.get('set-cookie')!.split(';')[0]
    const add = async (folder: string, person: string, mode: string) => {
      const target = path.join(stack.root, folder)
      fs.mkdirSync(target)
      const response = await call('/api/v1/server/backups', 'POST', owner, {path: target, person, mode})
      assert.equal(response.status, 201, await response.clone().text())
      return (await response.json()).backup.id as string
    }
    const everyone = await add('all', 'everyone', 'mirror')
    await add('owner-only', stack.owner.id, 'backup')
    const bobs = await add('bob', stack.bob.id, 'backup')

    await account.connect(stack.url, 'Bob PC', stack.bob.name, stack.bob.password)
    const client = (await account.client())!
    try {
      const seen = await fetchBackups(client)
      assert.deepEqual(seen?.map((b) => [b.id, b.mode]).sort(), [[everyone, 'mirror'], [bobs, 'backup']].sort())
      assert.ok(seen!.every((b) => !('path' in b) && !('person' in b)))
      assert.ok(seen!.every((b) => b.files === undefined), 'no count before a backup has run')
    } finally {
      client.close()
    }
  } finally {
    await stack.close()
  }
})
