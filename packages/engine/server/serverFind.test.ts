import assert from 'node:assert/strict'
import {test} from 'node:test'
import {findServers, parseHello, type FindLayer} from './serverFind.js'

const lan = [{name: 'Ethernet', address: '192.168.1.5', netmask: '255.255.255.0'}]

/** [answers] maps "host" to what its hello gives (undefined = a TCP port that is open but not a server). */
function layer(answers: Record<string, unknown>): FindLayer {
  return {
    connect: async (host) => host in answers,
    hello: async (host) => parseHello(answers[host]),
  }
}
const server = (version = '1.0.0', setup = false) => ({product: 'Keepfin Server', version, api: 1, setup})

test('finds a server on the home network', async () => {
  const found = await findServers({interfaces: lan, layer: layer({'192.168.1.20': server('1.2.3', true)})})
  assert.deepEqual(found, [{url: 'http://192.168.1.20:8420', version: '1.2.3', setup: true, route: 'lan'}])
})

test('ignores another product and answers that are not JSON', async () => {
  const found = await findServers({interfaces: lan, layer: layer({'192.168.1.7': {product: 'Other'}, '192.168.1.8': 'hello', '192.168.1.9': null})})
  assert.deepEqual(found, [])
})

test('lists this computer first, then the network, then Tailscale', async () => {
  const found = await findServers({
    interfaces: lan,
    tailscalePeers: [{name: 'nas.tail1.ts.net', address: '100.64.0.9', online: true}, {name: 'off', address: '100.64.0.10', online: false}],
    layer: layer({'127.0.0.1': server(), '192.168.1.20': server(), '100.64.0.9': server(), '100.64.0.10': server()}),
  })
  assert.deepEqual(found.map((s) => [s.url, s.route]), [
    ['http://localhost:8420', 'this'],
    ['http://192.168.1.20:8420', 'lan'],
    ['http://nas.tail1.ts.net:8420', 'tailscale'],
  ])
})

test('the same address is listed once', async () => {
  const found = await findServers({interfaces: [...lan, {name: 'Wi-Fi', address: '192.168.1.6', netmask: '255.255.255.0'}], layer: layer({'192.168.1.20': server()})})
  assert.equal(found.length, 1)
})

test('stops when the signal aborts', async () => {
  const controller = new AbortController()
  controller.abort()
  const found = await findServers({interfaces: lan, signal: controller.signal, layer: layer({'192.168.1.20': server()})})
  assert.deepEqual(found, [])
})
