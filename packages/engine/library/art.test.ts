// Real pictures beat stand-ins cut from a video frame (`<id>.frame.<ext>`), in one folder and across the library and device folders.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {ArtStore, LibraryArt} from './art.js'

const jpeg = (tag: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.from(tag)])
const png = (tag: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.from(tag)])

async function folder() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-art-'))
}

test('find prefers the real picture, and a frame never replaces it', async () => {
  const dir = await folder()
  const store = new ArtStore(dir)
  assert.equal(await store.put('a', jpeg('frame'), 'image/jpeg', true), true)
  assert.equal(path.basename((await store.find('a'))!), 'a.frame.jpg')
  assert.equal(await store.put('a', png('real')), true)
  assert.equal(path.basename((await store.find('a'))!), 'a.png')
  assert.deepEqual((await fs.readdir(dir)).sort(), ['a.png'], 'putting the real picture removed the frame')
  assert.equal(await store.put('a', jpeg('later-frame'), 'image/jpeg', true), true)
  assert.deepEqual((await fs.readdir(dir)).sort(), ['a.png'], 'a frame is not kept beside a real picture')
  assert.deepEqual(await store.ids(), ['a'])
})

test('a frame is its own file; remove, rename and prune handle both kinds', async () => {
  const dir = await folder()
  const store = new ArtStore(dir)
  await store.put('x', jpeg('f'), 'image/jpeg', true)
  await store.rename('x', 'y')
  assert.deepEqual(await fs.readdir(dir), ['y.frame.jpg'])
  assert.deepEqual(await store.ids(), ['y'])
  await store.prune(new Set())
  assert.deepEqual(await fs.readdir(dir), [])
  await store.put('z', jpeg('f'), 'image/jpeg', true)
  await store.remove('z')
  assert.deepEqual(await fs.readdir(dir), [])
})

test('LibraryArt: a real picture in the device folder beats a frame in the library folder, and a real put clears every frame', async () => {
  const legacy = await folder()
  const lib = await folder()
  const art = new LibraryArt(new ArtStore(legacy), () => lib)
  await new ArtStore(legacy).put('m', jpeg('real'))
  await new ArtStore(lib).put('m', jpeg('frame'), 'image/jpeg', true)
  assert.equal(path.dirname((await art.find('m'))!), legacy)
  assert.equal(await art.put('m', png('newer')), true)
  assert.deepEqual(await fs.readdir(legacy), [])
  assert.deepEqual(await fs.readdir(lib), ['m.png'])
  assert.equal(await art.put('m', jpeg('f'), 'image/jpeg', true), true)
  assert.deepEqual(await fs.readdir(lib), ['m.png'])
})

test('LibraryArt.migrate moves a frame as a frame', async () => {
  const legacy = await folder()
  const lib = await folder()
  const art = new LibraryArt(new ArtStore(legacy), () => lib)
  await new ArtStore(legacy).put('v', jpeg('f'), 'image/jpeg', true)
  assert.equal(await art.migrate('v'), true)
  assert.deepEqual(await fs.readdir(lib), ['v.frame.jpg'])
  assert.deepEqual(await fs.readdir(legacy), [])
})
