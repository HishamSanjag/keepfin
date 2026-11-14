import {test} from 'node:test'
import assert from 'node:assert/strict'
import {guardRequestLinks} from './request-links.js'

const never = async () => {
  throw new Error('no network in this test')
}

test('links to this machine, the local network and the metadata address are refused', async () => {
  for (const url of ['http://127.0.0.1/x', 'http://169.254.169.254/latest/meta-data', 'http://192.168.1.5/', 'http://[::1]/']) {
    for (const op of ['inspect', 'enqueue', 'startDiscovery', 'findMusicVideo']) {
      await assert.rejects(guardRequestLinks({op, url}, {hop: never}), /address on a private network/, `${op} ${url}`)
    }
  }
})

test('lists and the chosen recording are checked too', async () => {
  const resolve = async (host: string) => (host === 'good.example' ? ['93.184.216.34'] : ['10.0.0.1'])
  await assert.rejects(guardRequestLinks({op: 'enqueueDiscovered', urls: ['http://good.example/a', 'http://bad.example/b']}, {resolve}), /private network/)
  await assert.rejects(guardRequestLinks({op: 'setMusicChoice', url: 'http://good.example/a', musicChoice: {matchedUrl: 'http://127.0.0.1/'}}, {resolve, hop: async () => ({status: 200})}), /private network/)
  await guardRequestLinks({op: 'enqueueDiscovered', urls: ['http://good.example/a']}, {resolve})
})

test('a public link and other operations pass', async () => {
  const resolve = async () => ['93.184.216.34']
  await guardRequestLinks({op: 'inspect', url: 'https://good.example/v'}, {resolve, hop: async () => ({status: 200})})
  await guardRequestLinks({op: 'state'}, {resolve})
})
