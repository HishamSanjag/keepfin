import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clean, createLogger, formatBytes, loggerFromEnv, safeLink} from './log.js'

const fixed = () => new Date('2026-11-14T10:20:30.123Z')

function capture(options: Parameters<typeof createLogger>[0] = {}) {
  const out: string[] = []
  const err: string[] = []
  return {out, err, log: createLogger({now: fixed, out: (line) => out.push(line), err: (line) => err.push(line), ...options})}
}

test('a line has the time, a padded level, the area and the message', () => {
  const {out, log} = capture()
  log.info('auth', 'sign-in ok')
  assert.deepEqual(out, ['2026-11-14T10:20:30.123Z INFO  auth: sign-in ok'])
})

test('levels filter, and errors and warnings go to the error sink', () => {
  const {out, err, log} = capture({level: 'warn'})
  log.debug('server', 'd')
  log.info('server', 'i')
  log.warn('auth', 'w')
  log.error('server', 'e')
  assert.deepEqual(out, [])
  assert.deepEqual(err.map((line) => line.split(' ')[1]), ['WARN', 'ERROR'])
  assert.equal(log.enabled('info'), false)
  assert.equal(log.enabled('error'), true)
})

test('debug shows everything', () => {
  const {out, log} = capture({level: 'debug'})
  log.debug('server', 'GET /x 200')
  assert.equal(out.length, 1)
})

test('json format writes one object per line', () => {
  const {out, log} = capture({format: 'json'})
  log.info('download', 'queued "A"')
  assert.deepEqual(JSON.parse(out[0]), {time: '2026-11-14T10:20:30.123Z', level: 'info', area: 'download', message: 'queued "A"'})
})

test('the environment picks level and format, and a bad level means info', () => {
  const out: string[] = []
  const debug = loggerFromEnv({KEEPFIN_LOG_LEVEL: 'DEBUG', KEEPFIN_LOG_FORMAT: 'json'}, {out: (line) => out.push(line)})
  debug.debug('server', 'x')
  assert.equal(JSON.parse(out[0]).level, 'debug')
  assert.equal(loggerFromEnv({KEEPFIN_LOG_LEVEL: 'loud'}).enabled('debug'), false)
  assert.equal(loggerFromEnv({}).enabled('info'), true)
})

test('links lose their query and fragment and are capped', () => {
  assert.equal(safeLink('https://www.example.com/watch?v=abc&token=SECRET#t=3'), 'https://www.example.com/watch')
  assert.equal(safeLink('https://example.com/'), 'https://example.com')
  assert.equal(safeLink('not a link?secret=1'), 'not a link')
  assert.ok(safeLink(`https://example.com/${'a'.repeat(500)}`).length <= 165)
})

test('messages are one line, links are trimmed and secret values are hidden', () => {
  const text = clean('failed https://a.example/p?sig=ZZZ\nnext password=hunter2 token: abc123 Authorization: Bearer xyz')
  assert.equal(text.includes('ZZZ'), false)
  assert.equal(text.includes('hunter2'), false)
  assert.equal(text.includes('abc123'), false)
  assert.equal(text.includes('xyz'), false)
  assert.equal(text.includes('\n'), false)
  assert.match(text, /https:\/\/a\.example\/p /)
})

test('the engines are never named in a line', () => {
  const text = clean('yt-dlp and ffmpeg and gallery-dl and aria2c')
  assert.equal(/yt-dlp|ffmpeg|gallery-dl|aria2/i.test(text), false)
})

test('sizes read plainly', () => {
  assert.equal(formatBytes(undefined), 'unknown size')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB')
})
