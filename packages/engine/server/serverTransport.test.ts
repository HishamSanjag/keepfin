import assert from 'node:assert/strict'
import {test} from 'node:test'
import {HTTPS_NEEDED, ServerClient, transportProblem} from './serverClient.js'

test('plain http is allowed on the home network, this computer and Tailscale', () => {
  for (const url of ['http://10.0.0.5:8420', 'http://10.255.255.255', 'http://172.16.0.1', 'http://172.31.9.9:8420', 'http://192.168.1.20:8420', 'http://169.254.10.1', 'http://localhost:8420', 'http://127.0.0.1:8420', 'http://127.9.9.9', 'http://[::1]:8420', 'http://nas.local:8420', 'http://100.64.0.1', 'http://100.127.255.254:8420', 'http://my-server.tail1234.ts.net:8420']) assert.equal(transportProblem(url), undefined, url)
})

test('plain http to any other address is refused with plain words', () => {
  for (const url of ['http://example.com', 'http://8.8.8.8:8420', 'http://172.32.0.1', 'http://172.15.0.1', 'http://100.63.0.1', 'http://100.128.0.1', 'http://192.169.1.1', 'http://11.0.0.1', 'http://myserver', 'http://evil.local.example.com', 'http://ts.net.evil.com']) assert.equal(transportProblem(url), HTTPS_NEEDED, url)
  assert.equal(HTTPS_NEEDED, 'This address needs https. Use https://, a home-network address, or a Tailscale address.')
})

test('https is always allowed', () => {
  for (const url of ['https://example.com', 'https://8.8.8.8:8443', 'https://home.example.org/keepfin']) assert.equal(transportProblem(url), undefined, url)
})

test('a request to a public http address is refused before anything is sent', async () => {
  const client = new ServerClient('http://203.0.113.9:8420', 'token')
  await assert.rejects(client.request('GET', '/api/v1/sync/hello'), /needs https/)
  assert.throws(() => client.events(() => undefined, () => undefined), /needs https/)
  client.close()
})
