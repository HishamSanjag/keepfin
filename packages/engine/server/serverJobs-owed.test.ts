// "Download on this PC instead": the server's copy must be cancelled, or both would download. A cancel the server did not carry out
// (busy, an error) stays owed and is asked again on the next ticks; only success, or a server that no longer has the job, settles it.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {PeerHttpError} from '../net/client.js'
import {ServerJobs, type ServerDownload} from './serverJobs.js'

test('a cancel the server answered with an error is asked again until it is carried out, then never again', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'keepfin-owed-'))
  let up = false
  const cancels: number[] = []
  let failures = 2
  const client = {
    async json<T>(method: string, route: string): Promise<T> {
      if (route.endsWith('/cancel')) {
        cancels.push(Date.now())
        if (failures-- > 0) throw new PeerHttpError(503, 'busy', 'The server is busy.')
        return {} as T
      }
      if (route.startsWith('/v1/history')) return (method === 'GET' ? {cursor: 0, records: []} : {cursor: 0, added: 0}) as T
      throw new Error('not reachable in this test')
    },
  }
  const here: ServerDownload[] = []
  const lines: string[] = []
  const jobs = await ServerJobs.open({file: path.join(dir, 'jobs.json'), client, reachable: () => up, serverName: 'Your server', changed: () => undefined, pollMs: 20, downloadHere: async (d) => void here.push(d), log: (_level, line) => lines.push(line)})
  try {
    await jobs.send({url: 'https://video.example/1', format: {}, space: 'music'})
    const requestId = (jobs as unknown as {out: {list(): {requestId: string}[]}}).out.list()[0].requestId
    await jobs.act(requestId, 'here')
    assert.equal(here[0].space, 'music')
    up = true
    const end = Date.now() + 5_000
    while (cancels.length < 3 && Date.now() < end) await delay(20)
    assert.equal(cancels.length, 3, 'two refusals, then the cancel that worked')
    await delay(150)
    assert.equal(cancels.length, 3, 'settled: never asked again')
    assert.equal(lines.filter((line) => line.includes('still to be cancelled')).length, 1, 'said once in the log')
  } finally {
    jobs.close()
  }
})
