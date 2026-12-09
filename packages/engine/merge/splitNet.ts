// One MergeNet for a Combine that can name two kinds of "other device": a paired computer or phone (the network service) and the
// Keepfin Server (device id 'server'). Calls about a device go to its own side; calls about a library go to whoever can answer.
import {LOCAL_DEVICE_ID} from './localNet.js'
import type {MergeNet} from './types.js'

export function splitNet(devices: MergeNet, server: () => MergeNet | undefined, serverId: string, local?: MergeNet): MergeNet {
  const side = (deviceId: string): MergeNet | undefined => (deviceId === serverId ? server() : deviceId === LOCAL_DEVICE_ID ? local : devices)
  const needs = (deviceId: string) => {
    const net = side(deviceId)
    if (!net) throw new Error('Connect to the server first.')
    return net
  }
  return {
    offer: (deviceId) => side(deviceId)?.offer(deviceId),
    deviceName: (deviceId) => side(deviceId)?.deviceName(deviceId) ?? '',
    online: (deviceId) => side(deviceId)?.online?.(deviceId) ?? false,
    gap: (deviceId) => side(deviceId)?.gap?.(deviceId),
    join: (deviceId, libraryId, name, target, onProgress, signal) => needs(deviceId).join(deviceId, libraryId, name, target, onProgress, signal),
    holds: (libraryId) => devices.holds(libraryId) ?? server()?.holds(libraryId),
    published: (libraryId, actor, seq, timeoutMs) => (server()?.reachable(libraryId) ? server()!.published(libraryId, actor, seq, timeoutMs) : devices.published(libraryId, actor, seq, timeoutMs)),
    leave: (deviceId, libraryId, actor) => needs(deviceId).leave(deviceId, libraryId, actor),
    reachable: (libraryId) => devices.reachable(libraryId) || (server()?.reachable(libraryId) ?? false),
  }
}
