import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {startStack} from './stackKit.js'

const BASE = '/api/v1/server/backups'

test('backup routes require the owner, validate folders and modes, and retain files on removal', async () => {
  const stack = await startStack()
  const call = (route: string, method = 'GET', cookie = '', body?: unknown, origin = stack.url) => fetch(stack.url + route, {method, headers: {Origin: origin, Cookie: cookie, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)})
  const signin = async (person: {name: string; password: string}) => (await call('/api/v1/signin', 'POST', '', person)).headers.get('set-cookie')!.split(';')[0]
  try {
    const owner = await signin(stack.owner), bob = await signin(stack.bob)
    assert.equal((await call(BASE)).status, 401)
    for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await call(BASE, method, bob, method === 'POST' ? {} : undefined)).status, 403)
    const folder = path.join(stack.root, 'backup')
    fs.mkdirSync(folder)
    const input = {person: stack.owner.id, path: folder, mode: 'backup'}
    assert.equal((await call(BASE, 'POST', owner, input, 'http://elsewhere')).status, 403)
    assert.equal((await call(BASE, 'POST', owner, {...input, mode: 'twoWay'})).status, 400)
    assert.equal((await call(BASE, 'POST', owner, {...input, path: stack.media})).status, 400)
    assert.equal((await call(BASE, 'POST', owner, {...input, path: path.join(stack.root, 'missing')})).status, 400)
    assert.equal((await call(BASE, 'POST', owner, {...input, path: path.join(stack.root, 'config')})).status, 400)
    fs.writeFileSync(path.join(folder, 'keep.txt'), 'keep me')
    const response = await call(BASE, 'POST', owner, input)
    assert.equal(response.status, 201, await response.clone().text())
    const {backup} = await response.json()
    assert.equal(backup.everyHours, 24)
    assert.equal((await call(BASE, 'POST', owner, input)).status, 400)
    const listed = await (await call(BASE, 'GET', owner)).json()
    assert.equal(listed.backups.length, 1)
    const old = await fetch(stack.url + '/backups', {headers: {Cookie: owner}, redirect: 'manual'})
    assert.equal(old.headers.get('location'), '/settings/storage')
    assert.equal((await call(BASE + '/' + backup.id, 'DELETE', owner)).status, 200)
    assert.equal(fs.readFileSync(path.join(folder, 'keep.txt'), 'utf8'), 'keep me')
    assert.equal((await (await call(BASE, 'GET', owner)).json()).backups.length, 0)
  } finally { await stack.close() }
})
