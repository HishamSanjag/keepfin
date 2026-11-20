// What a connected computer sends to its server: a single link or each entry of a collection (one request per entry), with the music
// video and playlist choices, and how the server's queue is asked for them.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {hostJobs} from '../../packages/engine/server/hostJobs.js'
import {sendToServer, type ServerEnqueueDeps} from '../../packages/engine/server/serverEnqueue.js'
import type {ServerDownload} from '../../packages/engine/server/serverJobs.js'
import type {DownloadManager} from '../../packages/engine/manager.js'
import type {Request} from '../../packages/shared/contracts.js'

const audio = {type: 'audio', format: 'mp3', quality: 'best'}
async function sent(request: Request, extra: Partial<ServerEnqueueDeps> = {}) {
  const calls: {downloads: ServerDownload[]; here: boolean}[] = []
  const took = await sendToServer(request, {send: async (downloads, here) => (calls.push({downloads, here}), true), downloadHere: false, defaultPreset: 'audio-mp3', ...extra})
  return {took, calls}
}

test('a song with its music video and a playlist goes to the server with both choices', async () => {
  const {took, calls} = await sent({op: 'enqueue', url: 'https://music.youtube.com/watch?v=a', format: audio as never, videoId: 'vid', joinPlaylist: 'list-1', space: 's1'} as Request)
  assert.equal(took, true)
  assert.deepEqual(calls[0].downloads, [{url: 'https://music.youtube.com/watch?v=a', format: audio, options: undefined, space: 's1', musicVideo: true, joinPlaylist: 'list-1'}])
})

test('a video link with its own video, and a collection kept in sync, stay on this computer', async () => {
  assert.equal((await sent({op: 'enqueue', url: 'https://video.example/v', format: {type: 'video'} as never, videoId: 'v'} as Request)).took, false)
  assert.equal((await sent({op: 'enqueueDiscovered', urls: ['https://video.example/1'], keepInSync: {intervalHours: 24}} as Request)).took, false)
  assert.equal((await sent({op: 'enqueueDiscovered', urls: []} as Request)).took, false)
  assert.equal((await sent({op: 'enqueueDiscovered', urls: ['not a link']} as Request)).took, false, 'the queue here says what is wrong with the selection')
})

test('each selected entry of a collection is one request, in the preset asked for or the person\'s own default', async () => {
  const urls = ['https://music.youtube.com/watch?v=1', 'https://music.youtube.com/watch?v=2', 'https://music.youtube.com/watch?v=1']
  const {calls} = await sent({op: 'enqueueDiscovered', urls, preset: 'audio-mp3', findVideo: true, space: 's1'} as Request)
  assert.equal(calls.length, 1, 'one hand-over: the server is reachable or it is not, for all of them')
  assert.deepEqual(calls[0].downloads.map((one) => one.url), urls.slice(0, 2), 'a repeated link is one request')
  assert.ok(calls[0].downloads.every((one) => one.musicVideo === true && one.space === 's1' && (one.format as {type: string}).type === 'audio'))
  const own = await sent({op: 'enqueueDiscovered', urls: [urls[0]]} as Request, {defaults: {defaultPreset: '1080', options: {a: 1}}})
  assert.equal((own.calls[0].downloads[0].format as {type: string}).type, 'video')
  assert.deepEqual(own.calls[0].downloads[0].options, {a: 1})
})

test('"download here" and an unreachable server are the caller\'s to handle: nothing is sent', async () => {
  const none = await sendToServer({op: 'enqueue', url: 'https://video.example/v', format: {type: 'video'} as never} as Request, {send: async () => false, downloadHere: true, defaultPreset: 'best'})
  assert.equal(none, false)
})

test('the server queues a requested link as the person with the music video look-up and the playlist', async () => {
  const seen: unknown[][] = []
  const queue = {
    remoteView: () => undefined,
    inspect: async () => undefined,
    enqueue: async (...args: unknown[]) => void seen.push(args),
  } as unknown as DownloadManager
  const jobs = hostJobs({queue, as: (_person, work) => work(), defaultOptions: () => ({d: 1})})
  await jobs.create('bob', {jobId: 'j1', url: 'https://music.youtube.com/watch?v=a', format: audio, space: 's1', musicVideo: true, joinPlaylist: 'list-1'})
  assert.deepEqual(seen[0], ['https://music.youtube.com/watch?v=a', audio, {d: 1}, 's1', undefined, 'list-1', 'j1', true])
})
