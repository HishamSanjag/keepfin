// A library per person on a real host: what lands where, what each person's favorites and playlists are, the move of a server from
// before the split, and a restart that reloads everything from the per-person libraries.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {test} from 'node:test'
import {activeLibrary, boot, bob, boss, carol, favorite, importBoss, itemOf, library, musicOf, playlistItems, opsText, state, playlistsOf, registryOf, site, stop, stored, titles, upload} from './librariesKit.js'
test('a member\'s upload lands in a library of their own; favorites and playlists are each person\'s', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  await s.host!.welcome('carol')
  const mine = await upload(s, bob, 'bob.wav', 2)
  await importBoss(s)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, bob), access: {everyone: 'view'}}, bob)
  assert.deepEqual(await titles(s, boss), ['bob', 'boss'], 'the owner sees what is shared with them')
  assert.deepEqual(await titles(s, carol), ['bob'])

  // (b) the owner's favorite on a shared item is the owner's own; the member's is theirs
  await favorite(s, boss, mine, true)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, undefined, 'the owner did not favorite it for Bob')
  await favorite(s, bob, mine, true)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, carol, 'bob'))!.favorite, undefined)
  await favorite(s, boss, mine, false)
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true, 'taking the owner\'s favorite away leaves Bob\'s')
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, undefined)
  await favorite(s, boss, mine, true)

  // (c) a member's own playlist is theirs alone
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine]}}, bob)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Boss list', itemIds: []}}, boss)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
  assert.deepEqual(await playlistsOf(s, carol), [])

  await stop(s)

  // (a) the member's item is stored in the member's own library, the owner's is not there
  const registry = JSON.parse(fs.readFileSync(s.registry, 'utf8')) as {libraries: Record<string, {records: string}>}
  assert.deepEqual(Object.keys(registry.libraries).sort(), ['bob', 'carol'])
  assert.equal(fs.existsSync(path.join(s.media, '.keepfin', registry.libraries.bob.records)), true)
  const bobs = await stored(s, 'bob')
  assert.deepEqual(bobs.items.map((item) => item.title), ['bob'])
  assert.equal(bobs.items[0].favorite, true, 'the favorite stored there is Bob\'s')
  assert.deepEqual(bobs.collections.filter((list) => list.kind === 'own').map((list) => list.name), ['Bob list'])
  assert.deepEqual((await stored(s, 'carol')).items, [])
  assert.ok(s.logs.some((line) => line.startsWith('info library: library created for "bob"')))

  // (e) a restart reloads everything from the per-person libraries
  await boot(s, true)
  assert.deepEqual(await titles(s, boss), ['bob', 'boss'])
  assert.deepEqual(await titles(s, bob), ['bob'])
  assert.deepEqual(await titles(s, carol), ['bob'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
  assert.equal((await itemOf(s, carol, 'bob'))!.favorite, undefined)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'])
  assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
  assert.deepEqual(await playlistsOf(s, carol), [])
  assert.ok(!s.logs.some((line) => line.includes('moved')), 'nothing needed moving')
  await stop(s)
})

const playback = (s: Parameters<typeof favorite>[0], who: Parameters<typeof favorite>[1], id: string, position: number) => s.host!.handle({op: 'libraryPlayback', id, position, finished: false}, who)

test('a server from before the split is rebuilt on start: each person keeps their own favorites, plays and playlists', async () => {
  const s = site()
  await boot(s, false)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  const mine2 = await upload(s, bob, 'bob2.wav', 3)
  const owners = await importBoss(s)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, bob), access: {everyone: 'view'}}, bob)
  // before the split a favorite stored in an item's entry was always the first owner's; Bob's own were in his state file
  await favorite(s, bob, mine2, true)
  await favorite(s, boss, owners, true)
  await favorite(s, boss, mine, true)
  await playback(s, boss, mine, 40)
  await playback(s, bob, mine, 35)
  // Bob can only put the owner's item in a playlist while the owner's space is shared with him; the share is taken back afterwards
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, boss), access: {everyone: 'view'}}, boss)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine, owners], space: await musicOf(s, bob)}}, bob)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, boss), access: {}}, boss)
  await stop(s)
  assert.equal(fs.existsSync(s.registry), false, 'no registry before the split')
  const before = await activeLibrary(s)

  await boot(s, true)
  assert.ok(s.logs.some((line) => /^info library: moved 2 items, \d+ collections, \d+ spaces to their owners' libraries$/.test(line)), s.logs.join('\n'))
  assert.ok(s.logs.some((line) => /^info library: the first owner's library was rebuilt: \d+ items/.test(line)), s.logs.join('\n'))
  assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
  assert.deepEqual(await titles(s, boss), ['bob', 'bob2', 'boss'])
  // Bob's own favorite and play are his; the owner's favorite on Bob's item is the owner's alone
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, undefined, 'the owner\'s favorite did not become Bob\'s')
  assert.equal((await itemOf(s, bob, 'bob2'))!.favorite, true)
  assert.equal((await itemOf(s, bob, 'bob'))!.position, 35)
  assert.equal((await itemOf(s, bob, 'bob'))!.plays, 1)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true, 'the owner keeps their favorite on Bob\'s item')
  assert.equal((await itemOf(s, boss, 'bob'))!.position, 40)
  assert.equal((await itemOf(s, boss, 'boss'))!.favorite, true)
  assert.deepEqual(await playlistsOf(s, bob), ['Bob list'], 'a playlist from his state file is now one of his library')
  await stop(s)

  const registry = registryOf(s)
  const after = await activeLibrary(s)
  assert.notEqual(after.libraryId, before.libraryId, 'the first owner has a new library')
  assert.equal(registry.primarySanitized, true)
  assert.ok(registry.retired!.some((one) => one.libraryId === before.libraryId && one.reason === 'sanitized'), 'the old one is listed as retired')
  const bobs = await stored(s, 'bob')
  assert.equal(bobs.items.find((item) => item.title === 'bob')!.favorite, undefined, 'stored in Bob\'s library: no favorite on that item')
  assert.equal(bobs.items.find((item) => item.title === 'bob2')!.favorite, true)
  assert.deepEqual(bobs.collections.filter((list) => list.kind === 'own').map((list) => list.name), ['Bob list'])
  assert.deepEqual(bobs.collections.find((list) => list.kind === 'own')!.itemIds, [mine], 'read on its own, his library holds only his item')
  assert.deepEqual((await stored(s, 'bob', true)).collections.find((list) => list.kind === 'own')!.itemIds, [mine, owners], 'the owner\'s item stays in the stored playlist (a foreign entry)')
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.config, 'people', 'bob', 'state.json'), 'utf8')).playlists.length, 0, 'his state file let go of the playlist')

  // started again: where it belongs, nothing more to move or rebuild
  s.logs.length = 0
  await boot(s, true)
  assert.deepEqual(await titles(s, bob), ['bob', 'bob2'])
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, undefined)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
  assert.ok(!s.logs.some((line) => line.includes('moved') || line.includes('rebuil')), s.logs.join('\n'))
  // Bob sees the owner's item only while the owner's space is shared with him
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, boss), access: {everyone: 'view'}}, boss)
  assert.deepEqual(await playlistItems(s, bob, 'Bob list'), [mine, owners], 'after the restart (the legacy copy is gone) the owner\'s item is still in his playlist')
  await stop(s)
})

test('a member\'s playlist keeps a shared item of the owner across a restart, and loses it when the owner deletes the item', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  const owners = await importBoss(s)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, boss), access: {everyone: 'view'}}, boss)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Mixed', itemIds: [mine, owners]}}, bob)
  assert.deepEqual(await playlistItems(s, bob, 'Mixed'), [mine, owners])
  await stop(s)

  await boot(s, true)
  assert.deepEqual(await playlistItems(s, bob, 'Mixed'), [mine, owners], 'it survives a restart')
  assert.deepEqual(await playlistItems(s, boss, 'Mixed'), undefined, 'and is not the owner\'s playlist')
  await s.host!.handle({op: 'libraryDeleteFile', ids: [owners]}, boss)
  assert.deepEqual(await playlistItems(s, bob, 'Mixed'), [mine], 'the owner deleted it: it falls out')
  await stop(s)

  await boot(s, true)
  assert.deepEqual(await playlistItems(s, bob, 'Mixed'), [mine], 'and stays out after a restart')
  await stop(s)
})

/** A server from before the split with one item each and a favorite of the owner's on Bob's item; stopped, ready to be rebuilt. */
async function oldServer(s: ReturnType<typeof site>) {
  await boot(s, false)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  const owners = await importBoss(s)
  await s.host!.handle({op: 'spaceAccess', id: await musicOf(s, bob), access: {everyone: 'view'}}, bob)
  await favorite(s, boss, mine, true)
  await favorite(s, boss, owners, true)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Boss list', itemIds: [owners]}}, boss)
  const bobSpace = await musicOf(s, bob)
  await stop(s)
  return {mine, owners, bobSpace}
}

test('the rebuilt first-owner library holds no operation about anyone else; the old records stay, retired', async () => {
  const s = site()
  const {mine, owners, bobSpace} = await oldServer(s)
  const before = await activeLibrary(s)
  assert.ok(opsText(s, before.records).includes(mine), 'the old history does name the member\'s item (control)')

  await boot(s, true)
  assert.deepEqual(await titles(s, boss), ['bob', 'boss'])
  assert.equal((await itemOf(s, boss, 'boss'))!.favorite, true)
  assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true, 'the owner\'s favorite on a member\'s item is kept for the owner')
  assert.equal((await itemOf(s, bob, 'bob'))!.favorite, undefined, 'and is not the member\'s')
  assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
  await stop(s)

  const now = await activeLibrary(s)
  assert.notEqual(now.libraryId, before.libraryId)
  assert.notEqual(now.records, before.records)
  const text = opsText(s, now.records)
  assert.ok(text.includes(owners), 'the owner\'s own item is described')
  assert.ok(!text.includes(mine), 'nothing about the member\'s item')
  assert.ok(!text.includes(bobSpace), 'nothing about the member\'s space')
  const roles = Object.fromEntries((now.libraries ?? []).map((one) => [one.libraryId, one.role]))
  assert.equal(roles[before.libraryId], 'previous', 'the old library is listed, not active')
  assert.equal(roles[now.libraryId], 'active')
  assert.ok(opsText(s, before.records).length > 0, 'the old records are still on disk')
  const registry = registryOf(s)
  assert.ok(registry.retired!.some((one) => one.libraryId === before.libraryId))
  assert.ok(JSON.parse(fs.readFileSync(s.journal, 'utf8').trim().split('\n').pop()!).step === 'done')
  assert.ok(s.logs.some((line) => /^info library: the first owner's library was rebuilt: 1 items, 1 collections/.test(line)), s.logs.join('\n'))
})

for (const point of ['started', 'moved', 'batch', 'described', 'profile', 'folder', 'tidied']) {
  test(`a stop after the "${point}" step is picked up at the next start; nothing is applied twice`, async () => {
    const s = site()
    const {owners} = await oldServer(s)
    const before = await activeLibrary(s)
    await boot(s, true, (at) => {
      if (at === point) throw new Error(`stopped at ${at}`)
    })
    assert.ok(s.logs.some((line) => line.startsWith('error library: the first owner\'s library could not be rebuilt')), s.logs.join('\n'))
    // the server went on with the library it had
    assert.deepEqual(await titles(s, boss), ['bob', 'boss'])
    await stop(s)
    const mid = await activeLibrary(s)
    if (point !== 'folder' && point !== 'tidied') assert.equal(mid.libraryId, before.libraryId, 'still the old library until the switch')

    s.logs.length = 0
    await boot(s, true)
    assert.ok(s.logs.some((line) => line.includes('picking up the rebuild')), s.logs.join('\n'))
    assert.deepEqual(await titles(s, boss), ['bob', 'boss'])
    assert.equal((await itemOf(s, boss, 'boss'))!.favorite, true)
    assert.equal((await itemOf(s, boss, 'bob'))!.favorite, true)
    assert.deepEqual(await playlistsOf(s, boss), ['Boss list'])
    await stop(s)
    const done = await activeLibrary(s)
    assert.notEqual(done.libraryId, before.libraryId)
    assert.equal(opsText(s, done.records).split(owners).length - 1 > 0, true)
    assert.equal(registryOf(s).primarySanitized, true)
    const retired = registryOf(s).retired!.filter((one) => one.libraryId === before.libraryId)
    assert.equal(retired.length, 1, 'the old library is listed once')
  })
}

test('a removed person\'s library is closed and marked removed; it is not opened again', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  const mine = await upload(s, bob, 'bob.wav', 2)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Bob list', itemIds: [mine]}}, bob)
  await s.host!.removeLibrary('bob', 'move', 'boss')
  assert.ok(s.logs.some((line) => line.startsWith('info library: library of "bob" closed after their removal')), s.logs.join('\n'))
  assert.deepEqual(await titles(s, boss), ['bob'], 'the item went to the owner\'s library')
  await stop(s)
  const record = registryOf(s).libraries.bob
  assert.ok(record.removedAt)
  assert.ok(fs.existsSync(path.join(s.media, '.keepfin', record.records)), 'the records stay on disk')

  s.logs.length = 0
  await boot(s, true)
  assert.deepEqual(await titles(s, boss), ['bob'])
  assert.ok(!s.logs.some((line) => line.includes('library created for "bob"')), 'not reopened or recreated')
  assert.ok(registryOf(s).libraries.bob.removedAt)
  await stop(s)
})

test('the first owner\'s own-playlist change reaches their other tabs by push', async () => {
  const s = site()
  await boot(s, true)
  await s.host!.welcome('bob')
  await upload(s, bob, 'bob.wav', 2)
  await s.host!.handle({op: 'collectionSave', collection: {name: 'Tab list', itemIds: []}}, boss)
  const pushed = s.pushes.filter((one) => one.to === 'boss').flatMap((one) => (one.event as {collections?: {name: string}[]}).collections ?? [])
  assert.ok(pushed.some((list) => list.name === 'Tab list'), 'a push to the owner names the new playlist')
  assert.ok(!s.pushes.some((one) => one.to === 'bob' && JSON.stringify(one.event).includes('Tab list')), 'and nobody else')
  // a rename in one tab reaches the owner's other tabs (a push to the person reaches every session of theirs)
  const list = (await library(s, boss)).collections.find((one) => one.name === 'Tab list')!
  s.pushes.length = 0
  await s.host!.handle({op: 'collectionSave', collection: {...list, name: 'Renamed list'}}, boss)
  assert.ok(s.pushes.some((one) => one.to === 'boss' && JSON.stringify(one.event).includes('Renamed list')), 'the rename is pushed to the owner')
  assert.ok(!s.pushes.some((one) => one.to === 'bob' && JSON.stringify(one.event).includes('Renamed list')), 'and not to Bob')
  await stop(s)
})