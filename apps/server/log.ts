// The server's log: one line per event with a level and an area, to stdout (errors and warnings to stderr).
// Environment: KEEPFIN_LOG_LEVEL (error, warn, info, debug; default info), KEEPFIN_LOG_FORMAT=json for one JSON object per line.
export type Level = 'error' | 'warn' | 'info' | 'debug'
export type Area = 'server' | 'auth' | 'people' | 'download' | 'library' | 'files' | 'upload' | 'play'

export type Logger = {
  error(area: Area, message: string): void
  warn(area: Area, message: string): void
  info(area: Area, message: string): void
  debug(area: Area, message: string): void
  /** True when a line at this level would be written, so callers skip work that only feeds the log. */
  enabled(level: Level): boolean
}

export type LoggerOptions = {
  level?: Level
  format?: 'text' | 'json'
  /** Where info and debug lines go (a line without its newline). */
  out?: (line: string) => void
  /** Where warnings and errors go. */
  err?: (line: string) => void
  now?: () => Date
}

const RANK: Record<Level, number> = {error: 0, warn: 1, info: 2, debug: 3}
const MAX_LINE = 600
const MAX_LINK = 160

/** A link as it may be logged: scheme, host and path only (queries and fragments can carry tokens), and not too long. */
export function safeLink(link: string): string {
  let text = link.trim()
  try {
    const url = new URL(text)
    text = `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname}`
  } catch {
    text = text.split(/[?#]/)[0]
  }
  return text.length > MAX_LINK ? `${text.slice(0, MAX_LINK)}...` : text
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes < 0) return 'unknown size'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`
}

// The container log is user-facing, so the engines' own names never appear in it.
const TOOL_NAMES: [RegExp, string][] = [
  [/yt-dlp/gi, 'download engine'],
  [/gallery-dl/gi, 'gallery engine'],
  [/ffmpeg/gi, 'conversion'],
  [/aria2c?/gi, 'multi-connection transfers'],
]
const LINK = /\bhttps?:\/\/[^\s"'<>]+/gi
const SECRET = /\b(password|passwd|token|secret|cookie|authorization|setup code|code)\b(\s*[=:]\s*)(?:bearer\s+)?\S+/gi

/** Makes a message safe for one log line: no line breaks, no query strings, no values after a secret-looking word. */
export function clean(message: string): string {
  const flat = TOOL_NAMES.reduce(
    (text, [name, plain]) => text.replace(name, plain),
    message
      .replace(/[\r\n\t]+/g, ' ')
      .replace(LINK, (link) => safeLink(link))
      .replace(SECRET, '$1$2***'),
  )
  return flat.length > MAX_LINE ? `${flat.slice(0, MAX_LINE)}...` : flat
}

/** An error as one short line plus the first lines of its stack. */
export function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const frames = (error.stack ?? '').split('\n').slice(1, 4).map((line) => line.trim())
  return [error.message, ...frames].join(' | ')
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? 'info'
  const json = options.format === 'json'
  const out = options.out ?? ((line) => void process.stdout.write(`${line}\n`))
  const err = options.err ?? ((line) => void process.stderr.write(`${line}\n`))
  const now = options.now ?? (() => new Date())
  const enabled = (at: Level) => RANK[at] <= RANK[level]
  const write = (at: Level, area: Area, message: string) => {
    if (!enabled(at)) return
    const time = now().toISOString()
    const text = clean(message)
    const line = json ? JSON.stringify({time, level: at, area, message: text}) : `${time} ${at.toUpperCase().padEnd(5)} ${area}: ${text}`
    ;(at === 'error' || at === 'warn' ? err : out)(line)
  }
  return {
    error: (area, message) => write('error', area, message),
    warn: (area, message) => write('warn', area, message),
    info: (area, message) => write('info', area, message),
    debug: (area, message) => write('debug', area, message),
    enabled,
  }
}

/** The logger the environment asks for; an unknown level falls back to info. */
export function loggerFromEnv(env: Record<string, string | undefined> = process.env, sinks: Pick<LoggerOptions, 'out' | 'err'> = {}): Logger {
  const asked = (env.KEEPFIN_LOG_LEVEL ?? '').trim().toLowerCase()
  return createLogger({
    level: asked in RANK ? (asked as Level) : 'info',
    format: (env.KEEPFIN_LOG_FORMAT ?? '').trim().toLowerCase() === 'json' ? 'json' : 'text',
    ...sinks,
  })
}

/** Writes nothing; the default for code that is given no logger. */
export const quietLogger: Logger = {error() {}, warn() {}, info() {}, debug() {}, enabled: () => false}
