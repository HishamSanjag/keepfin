import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {PersonalSignIns} from './personal.js'

const FUTURE = 4102444800
const line = (domain: string, name: string, value: string, expiry = FUTURE) => `${domain}\tTRUE\t/\tTRUE\t${expiry}\t${name}\t${value}`
const file = (...lines: string[]) => `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`
const insta = file(line('.instagram.com', 'sessionid', 'SECRET-INSTA'), line('.instagram.com', 'csrftoken', 'x'))
const both = file(line('.instagram.com', 'sessionid', 'SECRET-INSTA'), line('.reddit.com', 'reddit_session', 'SECRET-REDDIT'))

function setup(shared = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-personal-'))
  let on = shared
  const signIns = new PersonalSignIns({
    fileOf: (id) => (id === 'boss' ? path.join(dir, 'queue-cookies.txt') : path.join(dir, 'people', id, 'cookies.txt')),
    primary: () => 'boss',
    shared: () => on,
    now: () => 1_000_000_000,
  })
  return {dir, signIns, setShared: (value: boolean) => void (on = value), done: () => fs.rmSync(dir, {recursive: true, force: true})}
}
const siteState = (state: ReturnType<PersonalSignIns['state']>, key: string) => state.sites.find((site) => site.key === key)!

test('a person\'s sign-ins are their own file; nobody else sees them in their state', () => {
  const f = setup()
  try {
    assert.deepEqual(f.signIns.save('amy', both), ['Instagram', 'Reddit'])
    assert.equal(fs.existsSync(path.join(f.dir, 'people', 'amy', 'cookies.txt')), true)
    assert.equal(siteState(f.signIns.state('amy'), 'instagram').signedIn, true)
    assert.equal(siteState(f.signIns.state('bob'), 'instagram').signedIn, false)
    assert.equal(f.signIns.sourceFor('bob', 'https://www.instagram.com/p/1/'), undefined)
    assert.deepEqual(f.signIns.sourceFor('amy', 'https://www.instagram.com/p/1/'), {file: path.join(f.dir, 'people', 'amy', 'cookies.txt')})
    assert.equal(JSON.stringify(f.signIns.state('amy')).includes('SECRET'), false, 'the state never carries a cookie value')
  } finally {
    f.done()
  }
})

test('a file that is not a cookies file, or is too large, is refused and replaces nothing', () => {
  const f = setup()
  try {
    f.signIns.save('amy', insta)
    assert.throws(() => f.signIns.save('amy', 'hello'), /Netscape-format/)
    assert.throws(() => f.signIns.save('amy', file(line('.a.com', 'x', 'y'.repeat(2_000_001)))), /too large/)
    assert.equal(siteState(f.signIns.state('amy'), 'instagram').signedIn, true)
  } finally {
    f.done()
  }
})

test('removing one site keeps the others; removing the last deletes the file; clear removes all', () => {
  const f = setup()
  try {
    f.signIns.save('amy', both)
    assert.equal(f.signIns.removeSite('amy', 'reddit'), true)
    assert.equal(siteState(f.signIns.state('amy'), 'reddit').signedIn, false)
    assert.equal(siteState(f.signIns.state('amy'), 'instagram').signedIn, true)
    assert.equal(f.signIns.removeSite('amy', 'reddit'), false)
    assert.equal(f.signIns.removeSite('amy', 'instagram'), true)
    assert.equal(fs.existsSync(path.join(f.dir, 'people', 'amy', 'cookies.txt')), false)
    f.signIns.save('amy', both)
    f.signIns.clear('amy')
    assert.deepEqual(f.signIns.names('amy'), [])
    assert.throws(() => f.signIns.removeSite('amy', 'nope'), /Unknown website/)
  } finally {
    f.done()
  }
})

test('members fall back on the first person\'s sign-ins only while an owner allows it, and only where they cover the link', () => {
  const f = setup()
  try {
    fs.writeFileSync(path.join(f.dir, 'queue-cookies.txt'), both)
    const link = 'https://www.reddit.com/r/x/comments/1/'
    assert.equal(f.signIns.sourceFor('amy', link), undefined)
    assert.equal(siteState(f.signIns.state('amy'), 'reddit').viaServer, undefined)
    f.setShared(true)
    assert.deepEqual(f.signIns.sourceFor('amy', link), {file: path.join(f.dir, 'queue-cookies.txt')})
    assert.equal(siteState(f.signIns.state('amy'), 'reddit').viaServer, true)
    assert.equal(siteState(f.signIns.state('amy'), 'reddit').signedIn, false)
    assert.equal(f.signIns.sourceFor('amy', 'https://vimeo.com/1'), undefined, 'a site the server has nothing for')
    // her own sign-in wins for a site she has
    f.signIns.save('amy', insta)
    assert.deepEqual(f.signIns.sourceFor('amy', 'https://www.instagram.com/p/1/'), {file: path.join(f.dir, 'people', 'amy', 'cookies.txt')})
    assert.equal(siteState(f.signIns.state('amy'), 'instagram').viaServer, undefined)
    assert.equal(siteState(f.signIns.state('amy'), 'reddit').viaServer, true)
    // the first person never "falls back" on themselves
    assert.equal(siteState(f.signIns.state('boss'), 'reddit').viaServer, undefined)
    f.setShared(false)
    assert.equal(f.signIns.sourceFor('bob', link), undefined)
  } finally {
    f.done()
  }
})
