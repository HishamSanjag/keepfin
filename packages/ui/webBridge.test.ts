import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {PushEvent} from '../shared/contracts'

test('after the events socket reconnects, the page asks for the state and the library again', async () => {
  const sockets: FakeSocket[] = []
  class FakeSocket {
    onopen?: () => void
    onmessage?: (message: {data: string}) => void
    onclose?: () => void
    constructor() {
      sockets.push(this)
    }
    close() {}
  }
  const asked: string[] = []
  const answers: Record<string, unknown> = {state: {jobs: []}, libraryResync: {seq: 4, items: []}}
  Object.assign(globalThis, {
    window: {},
    document: {querySelector: () => ({})},
    location: {protocol: 'http:', host: 'server.test'},
    WebSocket: FakeSocket,
    fetch: async (_url: string, init: {body: string}) => {
      const {op} = JSON.parse(init.body).request
      asked.push(op)
      return {ok: true, status: 200, json: async () => ({result: answers[op]})}
    },
  })
  await import('./webBridge')
  const events: PushEvent[] = []
  const stop = (globalThis as any).window.keepfin.onPush((event: PushEvent) => events.push(event))
  sockets[0].onopen!()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(asked, [], 'the first open asks for nothing')
  sockets[0].onclose!()
  await new Promise((resolve) => setTimeout(resolve, 1100))
  sockets[1].onopen!()
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(asked.sort(), ['libraryResync', 'state'])
  assert.deepEqual(events.map((event) => event.type).sort(), ['library', 'snapshot'])
  stop()
})
