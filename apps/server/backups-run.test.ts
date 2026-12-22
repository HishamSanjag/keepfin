import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {startStack} from './stackKit.js'
import {wav} from './librariesKit.js'
import type {LibraryDeleteResult, LibrarySnapshot} from '../../packages/shared/library.js'
import type {Snapshot} from '../../packages/shared/contracts.js'

const BASE = '/api/v1/server/backups'

test('a real server backs up a person, copies nothing on the second run, and keeps the definition after restart', async () => {
  const stack = await startStack()
  const caller = {personId: stack.bob.id, role: 'person' as const}
  let cookie = ''
  const call = (route: string, method = 'GET', body?: unknown) => fetch(stack.url + route, {method, headers: {Origin: stack.url, Cookie: cookie, 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)})
  const signin = async () => { cookie = (await call('/api/v1/signin', 'POST', stack.owner)).headers.get('set-cookie')!.split(';')[0] }
  try {
    await signin()
    const state = await stack.host.handle({op: 'state'}, caller) as Snapshot
    const music = state.settings.library.spaces.find(space => space.type === 'folder' && space.kind === 'music' && !space.from)!
    const source = path.join(stack.root, 'source.wav'), bytes = wav(3)
    fs.writeFileSync(source, bytes)
    await stack.host.importUploaded(music.id, source, '', caller)
    const library = await stack.host.sync!.source.libraryFor(stack.bob.id)
    const content = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
    const deadline = Date.now() + 15000
    while (!await library!.lib.findContent(content) && Date.now() < deadline) await delay(30)
    assert.ok(await library!.lib.findContent(content), 'the imported content is recorded before the backup')
    const folder = path.join(stack.root, 'backup')
    fs.mkdirSync(folder)
    const created = await call(BASE, 'POST', {person: stack.bob.id, path: folder, mode: 'backup'})
    assert.equal(created.status, 201, await created.clone().text())
    const {backup} = await created.json()
    const first = await call(BASE + '/' + backup.id + '/run', 'POST')
    assert.equal(first.status, 200, await first.clone().text())
    const one = (await first.json()).backup
    assert.ok(one.files >= 1)
    assert.ok(one.copied >= 1)
    const copied = (fs.readdirSync(folder, {recursive: true}) as string[]).find(file => file.endsWith('source.wav'))!
    assert.ok(copied)
    assert.deepEqual(fs.readFileSync(path.join(folder, copied)), bytes)
    const second = await call(BASE + '/' + backup.id + '/run', 'POST')
    assert.equal(second.status, 200, await second.clone().text())
    assert.equal((await second.json()).backup.copied, 0)
    await stack.stop(); await stack.start(); await signin()
    assert.equal((await (await call(BASE)).json()).backups[0].id, backup.id)
    const mirrorFolder = path.join(stack.root, 'mirror')
    fs.mkdirSync(mirrorFolder)
    const mirror = (await (await call(BASE, 'POST', {person: stack.bob.id, path: mirrorFolder, mode: 'mirror'})).json()).backup
    const runMirror = () => call(BASE + '/' + mirror.id + '/run', 'POST')
    const initialMirror = await runMirror()
    assert.equal(initialMirror.status, 200, await initialMirror.clone().text())
    const items = (await stack.host.handle({op: 'libraryState'}, caller) as LibrarySnapshot).items
    // just after a restart the server may still be reading the file, and Windows then refuses the delete
    const remove = async () => ((await stack.host.handle({op: 'libraryDeleteFile', ids: [items[0].id]}, caller)) as LibraryDeleteResult).failed
    let refused = await remove()
    for (const end = Date.now() + 15000; refused.length && Date.now() < end; refused = await remove()) await delay(200)
    assert.deepEqual(refused, [], 'the file is deleted before the mirror runs')
    const guarded = await runMirror()
    assert.equal(guarded.status, 400, 'the deletion guard holds a one-file mirror deletion')
    assert.ok(fs.existsSync(path.join(mirrorFolder, copied)))
    const confirmed = await call(BASE + '/' + mirror.id + '/run?confirmHeld=true', 'POST')
    assert.equal(confirmed.status, 200, await confirmed.clone().text())
    assert.ok(!fs.existsSync(path.join(mirrorFolder, copied)))
    const trashed = (fs.readdirSync(path.join(mirrorFolder, '.keepfin', 'trash'), {recursive: true}) as string[]).find(file => file.endsWith('source.wav'))!
    assert.deepEqual(fs.readFileSync(path.join(mirrorFolder, '.keepfin', 'trash', trashed)), bytes)
    const backupAfterDelete = await call(BASE + '/' + backup.id + '/run', 'POST')
    assert.equal(backupAfterDelete.status, 200, await backupAfterDelete.clone().text())
    assert.equal((await call(BASE + '/' + backup.id, 'DELETE')).status, 200)
    assert.deepEqual(fs.readFileSync(path.join(folder, copied)), bytes)
  } finally { await stack.close() }
})

