import type http from 'node:http'
import type {PublicPerson} from '../accounts.js'
import type {Logger} from '../log.js'

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export const BODY_LIMIT = 1024 * 1024

/** What a route file needs from the web layer. */
export type RouteContext = {
  req: http.IncomingMessage
  res: http.ServerResponse
  auth: {person: PublicPerson; sessionId: string; token: string}
  pathname: string
  method: string
  json(status: number, value: unknown, extra?: Record<string, string | string[]>): void
  readJson(): Promise<Record<string, unknown>>
  readText(): Promise<string>
  clientAddress(): string
  secure(): boolean
  log: Logger
}
