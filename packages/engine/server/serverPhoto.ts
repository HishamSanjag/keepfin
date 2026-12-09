// The signed-in person's profile photo for the account button: the renderer cannot reach the server, so it gets the photo as a data: URL.
import {collect} from '../net/client.js'
import type {ServerClient} from './serverClient.js'

export type ServerPhoto = {url: string; etag: string}

const MAX_BYTES = 2 * 1024 * 1024

/** The photo now: [known] when it did not change, undefined when the person has none (or an older server has no such route). */
export async function fetchPhoto(client: Pick<ServerClient, 'request'>, known: ServerPhoto | undefined, signal?: AbortSignal): Promise<ServerPhoto | undefined> {
  const response = await client.request('GET', '/api/v1/me/photo', {timeoutMs: 15_000, signal, headers: known ? {'If-None-Match': known.etag} : {}})
  if (response.status === 304) return response.res.resume(), known
  if (response.status !== 200) return response.res.resume(), undefined
  const type = String(response.headers['content-type'] ?? '').split(';')[0]
  const bytes = await collect(response.res, MAX_BYTES)
  if (!/^image\/(webp|jpeg|png)$/.test(type) || !bytes.length) return undefined
  return {url: `data:${type};base64,${bytes.toString('base64')}`, etag: String(response.headers.etag ?? '')}
}
